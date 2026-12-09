import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BrainCircuit,
  Calendar as CalendarIcon,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Link as LinkIcon,
  Paperclip,
  PauseCircle,
  PlayCircle,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { ApiFileAnchor } from '../lib/localFiles';
import { useAppStore } from '../stores/useAppStore';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { TopicSelector, matchTopicToEnemArea } from '../components/TopicSelector';
import { formatDateBR } from '../shared/rules';
import {
  CONTENT_FEELING_META,
  previewContentReviewCalculation,
} from '../shared/contentSrs';
import type {
  ContentFeeling,
  ContentReviewAlgorithmPreview,
  ContentReviewItem,
  ContentReviewScheduleSuggestion,
  ContentReviewsOverviewPayload,
  ContentReviewStatus,
  Subject,
} from '../shared/types';

type PageTab = 'queue' | 'calendar' | 'all';

const FEELING_ORDER: ContentFeeling[] = ['muito_dificil', 'dificil', 'bom', 'facil', 'dominado'];

function getPerformanceTierBadge(accuracyPct: number): { label: string; toneClass: string } {
  if (accuracyPct < 50) {
    return { label: 'Reforço prioritário', toneClass: 'text-[#EF4444] bg-[#EF4444]/10 border-[#EF4444]/30' };
  }
  if (accuracyPct < 70) {
    return { label: 'Em consolidação', toneClass: 'text-[#F59E0B] bg-[#F59E0B]/10 border-[#F59E0B]/30' };
  }
  if (accuracyPct < 90) {
    return { label: 'Bom domínio', toneClass: 'text-[var(--accent)] bg-[var(--accent-soft)] border-[var(--accent)]/35' };
  }
  if (accuracyPct < 100) {
    return { label: 'Alto nível', toneClass: 'text-[#22C55E] bg-[#22C55E]/10 border-[#22C55E]/30' };
  }
  return { label: 'Gabaritado', toneClass: 'text-[#10B981] bg-[#10B981]/10 border-[#10B981]/30' };
}

function getRetrievabilityTone(pct: number): string {
  if (pct >= 80) return '#10B981';
  if (pct >= 55) return '#F59E0B';
  return '#EF4444';
}

export function ContentReviewsPage() {
  const { navigate, pushToast, bumpData, dataVersion } = useAppStore();

  const [activeTab, setActiveTab] = useState<PageTab>('queue');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<ContentReviewsOverviewPayload | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  // Filters on "Todos os Conteúdos"
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ContentReviewStatus>('all');
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  // Calendar tab state
  const [calendarMonth, setCalendarMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string | null>(null);

  // Create / Log Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'log'>('create');
  const [loggingItem, setLoggingItem] = useState<ContentReviewItem | null>(null);

  const [formTitle, setFormTitle] = useState('');
  const [formSubjectId, setFormSubjectId] = useState<string>('');
  const [formSyllabusKey, setFormSyllabusKey] = useState<string | null>(null);
  const [formTotalQ, setFormTotalQ] = useState<number>(20);
  const [formCorrectQ, setFormCorrectQ] = useState<number>(14);
  const [formFeeling, setFormFeeling] = useState<ContentFeeling>('bom');
  const [formNotes, setFormNotes] = useState('');
  const [formSyncSchedule, setFormSyncSchedule] = useState<boolean>(true);
  const [formPreferredDate, setFormPreferredDate] = useState<string>('');
  const [formExternalUrl, setFormExternalUrl] = useState('');
  const [formExternalName, setFormExternalName] = useState('');
  const [formPendingFiles, setFormPendingFiles] = useState<File[]>([]);
  const [savingForm, setSavingForm] = useState(false);

  // Live preview from server
  const [serverPreview, setServerPreview] = useState<{
    preview: ContentReviewAlgorithmPreview;
    scheduleSuggestion: ContentReviewScheduleSuggestion;
  } | null>(null);

  // Edit metadata modal
  const [editModalItem, setEditModalItem] = useState<ContentReviewItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubjectId, setEditSubjectId] = useState('');
  const [editSyllabusKey, setEditSyllabusKey] = useState<string | null>(null);
  const [editNextDate, setEditNextDate] = useState('');
  const [editStatus, setEditStatus] = useState<ContentReviewStatus>('ativo');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Inline attachment link state per expanded item
  const [inlineLinkTargetId, setInlineLinkTargetId] = useState<number | null>(null);
  const [inlineLinkUrl, setInlineLinkUrl] = useState('');
  const [inlineLinkName, setInlineLinkName] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [revPayload, subList] = await Promise.all([
        api.get<ContentReviewsOverviewPayload>('/content-reviews'),
        api.get<Subject[]>('/subjects'),
      ]);
      setOverview(revPayload);
      const activeSubs = (Array.isArray(subList) ? subList : []).filter((s) => !s.deleted_at && !s.archived);
      setSubjects(activeSubs);
      setSelectedCalendarDate((prev) => prev || revPayload.todayIso);
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao carregar revisões de conteúdo.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const openCreateModal = useCallback(
    (prefill?: { title?: string; subject?: { id?: number | null } }) => {
      setModalMode('create');
      setLoggingItem(null);
      setFormTitle(prefill?.title || '');
      const subId =
        prefill?.subject?.id && subjects.some((s) => s.id === prefill.subject?.id)
          ? String(prefill.subject.id)
          : subjects[0]
            ? String(subjects[0].id)
            : '';
      setFormSubjectId(subId);
      setFormSyllabusKey(null);
      setFormTotalQ(20);
      setFormCorrectQ(12);
      setFormFeeling('bom');
      setFormNotes('');
      setFormSyncSchedule(true);
      setFormPreferredDate('');
      setFormExternalUrl('');
      setFormExternalName('');
      setFormPendingFiles([]);
      setModalOpen(true);
    },
    [subjects]
  );

  const openLogModal = useCallback((item: ContentReviewItem) => {
    setModalMode('log');
    setLoggingItem(item);
    setFormTitle(item.title);
    setFormSubjectId(item.subject_id ? String(item.subject_id) : '');
    setFormSyllabusKey(item.syllabus_key);
    setFormTotalQ(Math.max(1, item.last_total_questions || 15));
    setFormCorrectQ(Math.min(Math.max(1, item.last_total_questions || 15), item.last_correct_questions ?? 10));
    setFormFeeling(item.last_feeling || 'bom');
    setFormNotes('');
    setFormSyncSchedule(Boolean(item.sync_schedule));
    setFormPreferredDate('');
    setFormExternalUrl('');
    setFormExternalName('');
    setFormPendingFiles([]);
    setModalOpen(true);
  }, []);

  // Listen to Ctrl+K global event
  useEffect(() => {
    const onNewEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ prefill?: { title?: string; subject?: { id?: number | null } } }>).detail;
      openCreateModal(detail?.prefill);
    };
    window.addEventListener('enemhub:new-content-review', onNewEvent);
    return () => window.removeEventListener('enemhub:new-content-review', onNewEvent);
  }, [openCreateModal]);

  const todayIso = overview?.todayIso || new Date().toISOString().slice(0, 10);

  // Instant local calculation while server preview debounces
  const localPreview = useMemo(() => {
    const safeTotal = Math.max(1, Number(formTotalQ) || 1);
    const safeCorrect = Math.max(0, Math.min(safeTotal, Number(formCorrectQ) || 0));
    return previewContentReviewCalculation({
      totalQuestions: safeTotal,
      correctQuestions: safeCorrect,
      feeling: formFeeling,
      todayIso,
      state: loggingItem
        ? {
            easeFactor: loggingItem.ease_factor,
            difficultyScore: loggingItem.difficulty_score,
            stabilityDays: loggingItem.stability_days,
            intervalDays: loggingItem.interval_days,
            repetitions: loggingItem.repetitions,
            lapses: loggingItem.lapses,
          }
        : undefined,
    });
  }, [formTotalQ, formCorrectQ, formFeeling, todayIso, loggingItem]);

  useEffect(() => {
    if (!modalOpen) return;
    const safeTotal = Math.max(1, Number(formTotalQ) || 1);
    const safeCorrect = Math.max(0, Math.min(safeTotal, Number(formCorrectQ) || 0));
    const timer = window.setTimeout(() => {
      api
        .post<{ preview: ContentReviewAlgorithmPreview; scheduleSuggestion: ContentReviewScheduleSuggestion }>(
          '/content-reviews/preview',
          {
            content_review_id: loggingItem?.id,
            subject_id: formSubjectId ? Number(formSubjectId) : null,
            syllabus_key: formSyllabusKey,
            total_questions: safeTotal,
            correct_questions: safeCorrect,
            feeling: formFeeling,
          }
        )
        .then((res) => setServerPreview(res))
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(timer);
  }, [modalOpen, loggingItem?.id, formSubjectId, formSyllabusKey, formTotalQ, formCorrectQ, formFeeling]);

  const activePreview = serverPreview?.preview ?? localPreview;
  const scheduleSuggestion = serverPreview?.scheduleSuggestion ?? null;

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeTotal = Math.max(1, Number(formTotalQ) || 1);
    const safeCorrect = Math.max(0, Math.min(safeTotal, Number(formCorrectQ) || 0));

    if (modalMode === 'create' && !formTitle.trim() && !formSyllabusKey) {
      pushToast({ message: 'Informe o assunto estudado ou selecione um tópico do edital.', tone: 'warning' });
      return;
    }

    setSavingForm(true);
    try {
      let savedItem: ContentReviewItem;
      if (modalMode === 'create') {
        savedItem = await api.post<ContentReviewItem>('/content-reviews', {
          title: formTitle.trim() || undefined,
          subject_id: formSubjectId ? Number(formSubjectId) : null,
          syllabus_key: formSyllabusKey,
          total_questions: safeTotal,
          correct_questions: safeCorrect,
          feeling: formFeeling,
          notes: formNotes.trim() || null,
          sync_schedule: formSyncSchedule,
          preferred_schedule_date: formPreferredDate || null,
          external_list_url: formExternalUrl.trim() || null,
          external_list_name: formExternalName.trim() || null,
        });
      } else if (loggingItem) {
        savedItem = await api.post<ContentReviewItem>(`/content-reviews/${loggingItem.id}/log`, {
          total_questions: safeTotal,
          correct_questions: safeCorrect,
          feeling: formFeeling,
          note: formNotes.trim() || null,
          sync_schedule: formSyncSchedule,
          preferred_schedule_date: formPreferredDate || null,
          external_list_url: formExternalUrl.trim() || null,
          external_list_name: formExternalName.trim() || null,
        });
      } else {
        return;
      }

      if (formPendingFiles.length > 0 && savedItem?.id) {
        const fd = new FormData();
        fd.append('kind', 'lista');
        for (const f of formPendingFiles) {
          fd.append('files', f);
        }
        await api.upload(`/content-reviews/${savedItem.id}/files`, fd);
      }

      setModalOpen(false);
      pushToast({
        message:
          modalMode === 'create'
            ? `Revisão de "${savedItem.title}" programada para ${formatDateBR(savedItem.next_review_date)}!`
            : `Nova rodada salva! Próxima revisão em ${formatDateBR(savedItem.next_review_date)}.`,
        tone: 'success',
        actionLabel: savedItem.linked_schedule_entry_id ? 'Ver Cronograma' : undefined,
        onAction: savedItem.linked_schedule_entry_id ? () => navigate('/cronograma') : undefined,
      });
      bumpData();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      pushToast({ message: msg || 'Erro ao salvar revisão de conteúdo.', tone: 'error' });
    } finally {
      setSavingForm(false);
    }
  };

  const handleSyncSchedule = async (item: ContentReviewItem) => {
    try {
      const res = await api.post<{ item: ContentReviewItem; suggestion: ContentReviewScheduleSuggestion }>(
        `/content-reviews/${item.id}/sync-schedule`,
        {}
      );
      pushToast({
        message: `Encaixado no Cronograma em ${formatDateBR(res.suggestion.suggestedDate)} (${res.suggestion.startTime}–${res.suggestion.endTime}).`,
        tone: 'success',
        actionLabel: 'Abrir Cronograma',
        onAction: () => navigate('/cronograma'),
      });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao encaixar no Cronograma.', tone: 'error' });
    }
  };

  const handleToggleStatus = async (item: ContentReviewItem, nextStatus: ContentReviewStatus) => {
    try {
      await api.patch(`/content-reviews/${item.id}`, { status: nextStatus });
      pushToast({
        message:
          nextStatus === 'pausado'
            ? 'Revisão pausada.'
            : nextStatus === 'concluido'
              ? 'Conteúdo marcado como concluído.'
              : 'Revisão reativada.',
        tone: 'info',
      });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao atualizar status.', tone: 'error' });
    }
  };

  const handleDeleteItem = async (item: ContentReviewItem) => {
    try {
      await api.del(`/content-reviews/${item.id}`);
      pushToast({ message: `"${item.title}" movido para a lixeira.`, tone: 'info' });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao excluir conteúdo.', tone: 'error' });
    }
  };

  const openEditModal = (item: ContentReviewItem) => {
    setEditModalItem(item);
    setEditTitle(item.title);
    setEditSubjectId(item.subject_id ? String(item.subject_id) : '');
    setEditSyllabusKey(item.syllabus_key);
    setEditNextDate(item.next_review_date);
    setEditStatus(item.status);
    setEditNotes(item.notes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalItem || !editTitle.trim()) return;
    setSavingEdit(true);
    try {
      await api.patch(`/content-reviews/${editModalItem.id}`, {
        title: editTitle.trim(),
        subject_id: editSubjectId ? Number(editSubjectId) : null,
        syllabus_key: editSyllabusKey,
        next_review_date: editNextDate,
        status: editStatus,
        notes: editNotes.trim() || null,
      });
      setEditModalItem(null);
      pushToast({ message: 'Assunto atualizado.', tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao editar assunto.', tone: 'error' });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUploadInlineFiles = async (itemId: number, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const fd = new FormData();
    fd.append('kind', 'lista');
    Array.from(fileList).forEach((f) => fd.append('files', f));
    try {
      await api.upload(`/content-reviews/${itemId}/files`, fd);
      pushToast({ message: 'Lista anexada!', tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'Erro ao enviar arquivo.', tone: 'error' });
    }
  };

  const handleAttachInlineLink = async (itemId: number) => {
    if (!inlineLinkUrl.trim()) return;
    try {
      await api.post(`/content-reviews/${itemId}/files`, {
        kind: 'lista',
        external_url: inlineLinkUrl.trim(),
        original_name: inlineLinkName.trim() || 'Lista de revisão (link)',
      });
      setInlineLinkTargetId(null);
      setInlineLinkUrl('');
      setInlineLinkName('');
      pushToast({ message: 'Link da lista salvo!', tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message || 'URL inválida.', tone: 'error' });
    }
  };

  const handleDeleteAttachment = async (itemId: number, fileId: number) => {
    try {
      await api.del(`/content-reviews/${itemId}/files/${fileId}`);
      pushToast({ message: 'Anexo removido.', tone: 'info' });
      bumpData();
    } catch {
      pushToast({ message: 'Erro ao remover anexo.', tone: 'error' });
    }
  };

  const filteredItems = useMemo(() => {
    const items = overview?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (subjectFilter !== 'all' && String(item.subject_id ?? '') !== subjectFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.subject_name || ''} ${item.topic_title || ''} ${item.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview?.items, searchQuery, subjectFilter, statusFilter]);

  const calendarCells = useMemo(() => {
    const [yr, mo] = calendarMonth.split('-').map(Number);
    const first = new Date(yr, mo - 1, 1, 12);
    const startOffset = (first.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startOffset);

    const cells: Array<{
      iso: string;
      dayNum: number;
      inMonth: boolean;
      data?: ContentReviewsOverviewPayload['calendarDays'][string];
    }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === mo - 1,
        data: overview?.calendarDays?.[iso],
      });
    }
    return cells;
  }, [calendarMonth, overview?.calendarDays]);

  const shiftMonth = (delta: number) => {
    const [yr, mo] = calendarMonth.split('-').map(Number);
    const d = new Date(yr, mo - 1 + delta, 1, 12);
    setCalendarMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const selectedDayItems = useMemo(() => {
    if (!selectedCalendarDate || !overview) return [];
    return (overview.items || []).filter(
      (it) => it.status === 'ativo' && it.next_review_date === selectedCalendarDate
    );
  }, [selectedCalendarDate, overview]);

  const summary = overview?.summary;
  const dueQueue = overview?.dueQueue ?? [];
  const totalDueToday = (summary?.dueTodayCount ?? 0) + (summary?.overdueCount ?? 0);

  const monthHeadingLabel = useMemo(() => {
    const [yr, mo] = calendarMonth.split('-').map(Number);
    const d = new Date(yr, mo - 1, 15, 12);
    return d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  }, [calendarMonth]);

  return (
    <div className="space-y-6">
      {/* Header + Switcher Flashcards <-> Revisão de Conteúdos */}
      <div className="rounded-[20px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--surface-2)]/80 border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => navigate('/revisoes')}
              className="px-3 py-1 rounded-full text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCw className="w-3 h-3" /> Flashcards
            </button>
            <span className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold inline-flex items-center gap-1.5">
              <BrainCircuit className="w-3 h-3" /> Revisão de Conteúdos
            </span>
          </div>

          <div>
            <h1 className="text-xl font-display font-bold tracking-tight">Revisão de Conteúdos</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Lembretes espaçados por acertos em listas de questões, sensação no assunto, peso no edital e encaixe no Cronograma Semanal.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/cronograma')}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] text-xs font-semibold hover:border-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <CalendarRange className="w-3.5 h-3.5 text-[var(--accent)]" /> Ver Cronograma
          </button>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Novo assunto / lista
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Para revisar hoje</div>
          <div className="text-2xl font-display font-bold font-mono-tabular text-[var(--accent)]">
            {totalDueToday}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            {summary?.overdueCount ?? 0} em atraso · {summary?.dueTodayCount ?? 0} de hoje
          </div>
        </div>

        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Acurácia média</div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {summary?.avgAccuracyPct !== null && summary?.avgAccuracyPct !== undefined
              ? `${summary.avgAccuracyPct}%`
              : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            {summary?.totalActive ?? 0} assuntos ativos · {summary?.upcoming7dCount ?? 0} nos próx. 7d
          </div>
        </div>

        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">Retenção estimada (FSRS)</div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {summary?.avgRetrievabilityPct !== null && summary?.avgRetrievabilityPct !== undefined
              ? `${summary.avgRetrievabilityPct}%`
              : '—'}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)]">
            Curva de memória pelos intervalos atuais
          </div>
        </div>

        <div className="rounded-[18px] liquid-glass p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">No Cronograma Semanal</div>
          <div className="text-2xl font-display font-bold font-mono-tabular">
            {summary?.syncedScheduleCount ?? 0}
          </div>
          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
            {summary?.masteredCount ?? 0} consolidados (21d+)
          </div>
        </div>
      </div>

      {/* Main Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPills
          groupId="content-reviews-tabs"
          value={activeTab}
          onChange={(v) => setActiveTab(v as PageTab)}
          options={[
            { value: 'queue', label: `Fila & Lembretes (${dueQueue.length})` },
            { value: 'calendar', label: 'Calendário & Semana' },
            { value: 'all', label: `Todos os Conteúdos (${overview?.items.length ?? 0})` },
          ]}
        />
      </div>

      {loading && !overview ? (
        <div className="rounded-[20px] liquid-glass p-10 text-center text-xs text-[var(--text-secondary)]">
          Carregando revisões de conteúdos...
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* TAB 1: FILA & LEMBRETES DO DIA                                 */}
          {/* ============================================================== */}
          {activeTab === 'queue' && (
            <div className="space-y-4">
              {dueQueue.length === 0 ? (
                <div className="rounded-[22px] liquid-glass p-8 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base font-display font-bold">Nenhum lembrete atrasado ou vencendo hoje!</h2>
                    <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                      Sempre que terminar uma lista de questões ou estudar um tópico novo, registre aqui seus acertos para o Nexo calcular a próxima data ideal.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openCreateModal()}
                      className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> Registrar assunto estudado
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('calendar')}
                      className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-medium"
                    >
                      Ver calendário da semana
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {dueQueue.map((item, idx) => {
                    const tier = getPerformanceTierBadge(item.last_accuracy_pct);
                    const feelingMeta = CONTENT_FEELING_META[item.last_feeling] ?? CONTENT_FEELING_META.bom;
                    const retColor = getRetrievabilityTone(item.retrievability_pct);
                    const isHero = idx === 0;

                    return (
                      <div
                        key={item.id}
                        className={`rounded-[22px] liquid-glass p-5 space-y-4 ${
                          isHero ? 'border border-[var(--accent)]/40' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              {item.is_overdue ? (
                                <span className="inline-flex items-center gap-1 font-bold text-[#EF4444]">
                                  <AlertCircle className="w-3.5 h-3.5" />
                                  Em atraso há {item.overdue_days} {item.overdue_days === 1 ? 'dia' : 'dias'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-bold text-[var(--accent)]">
                                  <Sparkles className="w-3.5 h-3.5" />
                                  Hoje, revisar este conteúdo
                                </span>
                              )}
                              {item.subject_name && (
                                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] font-medium">
                                  <span>·</span>
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: item.subject_color || 'var(--accent)' }}
                                  />
                                  {item.subject_name}
                                </span>
                              )}
                              {item.topic_incidence_label && (
                                <span className="text-[var(--text-tertiary)]">
                                  · {item.board || 'Edital'} ({item.topic_incidence_label})
                                </span>
                              )}
                            </div>

                            <h3 className="text-base sm:text-lg font-display font-bold tracking-tight">
                              {item.title}
                            </h3>

                            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] font-mono-tabular">
                              <span>
                                Última lista: <strong className="text-[var(--text-primary)]">{item.last_correct_questions}/{item.last_total_questions}</strong> acertos ({item.last_accuracy_pct}%)
                              </span>
                              <span>·</span>
                              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-sans font-semibold ${tier.toneClass}`}>
                                {tier.label}
                              </span>
                              <span>·</span>
                              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-sans font-semibold ${feelingMeta.toneClass}`}>
                                {feelingMeta.label}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <div className="text-right">
                              <div className="text-[11px] text-[var(--text-tertiary)]">Retenção estimada</div>
                              <div className="text-lg font-display font-bold font-mono-tabular" style={{ color: retColor }}>
                                {item.retrievability_pct}%
                              </div>
                            </div>
                            <div className="w-28 h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{ width: `${item.retrievability_pct}%`, backgroundColor: retColor }}
                              />
                            </div>
                          </div>
                        </div>

                        {item.last_algorithm_reason && (
                          <div className="rounded-xl bg-[var(--surface-2)]/70 px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                            {item.last_algorithm_reason}
                          </div>
                        )}

                        {/* Attached files / external lists */}
                        {item.files.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            {item.files.map((f) =>
                              f.external_url ? (
                                <a
                                  key={f.id}
                                  href={f.external_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 text-[var(--accent)]" />
                                  <span className="truncate max-w-[200px]">{f.original_name}</span>
                                </a>
                              ) : (
                                <ApiFileAnchor
                                  key={f.id}
                                  apiPath={`/api/files/content_review/${f.id}`}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] transition-colors"
                                >
                                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                                  <span className="truncate max-w-[200px]">{f.original_name}</span>
                                </ApiFileAnchor>
                              )
                            )}
                          </div>
                        )}

                        {/* Card Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-tertiary)] font-mono-tabular">
                            <span>Estabilidade: {item.stability_days}d</span>
                            <span>·</span>
                            <span>Fator SM-2: {item.ease_factor}</span>
                            <span>·</span>
                            <span>Rodadas: {item.logs_count}</span>
                            {item.linked_schedule_date && (
                              <>
                                <span>·</span>
                                <button
                                  type="button"
                                  onClick={() => navigate('/cronograma')}
                                  className="text-[var(--accent)] hover:underline inline-flex items-center gap-1 font-sans font-medium"
                                >
                                  <CalendarRange className="w-3 h-3" />
                                  No Cronograma ({formatDateBR(item.linked_schedule_date)} {item.linked_schedule_time})
                                </button>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {!item.linked_schedule_entry_id && (
                              <button
                                type="button"
                                onClick={() => void handleSyncSchedule(item)}
                                className="px-3 py-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium inline-flex items-center gap-1.5"
                              >
                                <CalendarRange className="w-3.5 h-3.5 text-[var(--accent)]" /> Encaixar no Cronograma
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openLogModal(item)}
                              className="px-4 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Registrar nova lista / Concluir
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: PRÉVIA DA SEMANA & CALENDÁRIO MENSAL                    */}
          {/* ============================================================== */}
          {activeTab === 'calendar' && (
            <div className="space-y-6">
              {/* 7-Day Week Preview */}
              <section className="rounded-[22px] liquid-glass p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-display font-bold">Prévia da Semana (Próximos 7 dias)</h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Visualize o volume diário de revisões programadas e quais batem com o dia da matéria no seu Cronograma.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/cronograma')}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                  >
                    Abrir Cronograma Semanal <CalendarRange className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
                  {(overview?.weekPreview ?? []).map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedCalendarDate(day.date)}
                      className={`text-left rounded-2xl border p-3 space-y-2 transition-colors flex flex-col justify-between min-h-[145px] ${
                        selectedCalendarDate === day.date
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35'
                          : day.isToday
                            ? 'border-[var(--accent)]/40 bg-[var(--surface-2)]/75'
                            : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/45 hover:bg-[var(--surface-2)]/75'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-[var(--text-primary)]">{day.label}</span>
                          <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                            {day.date.slice(8, 10)}/{day.date.slice(5, 7)}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                          {day.items.length === 0
                            ? 'Livre'
                            : `${day.items.length} ${day.items.length === 1 ? 'revisão' : 'revisões'}`}
                          {day.hasScheduleMatchCount > 0 && (
                            <span className="text-[#10B981]"> · {day.hasScheduleMatchCount} no dia da matéria</span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 w-full">
                        {day.items.slice(0, 3).map((it) => (
                          <div
                            key={it.id}
                            className="rounded-lg bg-[var(--surface-1)]/85 px-2 py-1 text-[11px] flex items-center gap-1.5"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: it.subject_color || 'var(--accent)' }}
                            />
                            <span className="truncate flex-1 font-medium">{it.title}</span>
                          </div>
                        ))}
                        {day.items.length > 3 && (
                          <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)] pl-1">
                            +{day.items.length - 3} mais
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Monthly Calendar + Day Detail Panel */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <section className="lg:col-span-2 rounded-[22px] liquid-glass p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-display font-bold capitalize">{monthHeadingLabel}</h2>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => shiftMonth(-1)}
                        aria-label="Mês anterior"
                        className="p-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCalendarMonth(todayIso.slice(0, 7));
                          setSelectedCalendarDate(todayIso);
                        }}
                        className="px-3 py-1 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold"
                      >
                        Hoje
                      </button>
                      <button
                        type="button"
                        onClick={() => shiftMonth(1)}
                        aria-label="Próximo mês"
                        className="p-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-[var(--text-tertiary)]">
                    {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d) => (
                      <div key={d} className="py-1">
                        {d}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarCells.map((cell) => {
                      const isToday = cell.iso === todayIso;
                      const isSelected = cell.iso === selectedCalendarDate;
                      const count = cell.data?.count ?? 0;
                      const hasOverdue = (cell.data?.overdueCount ?? 0) > 0;
                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          onClick={() => setSelectedCalendarDate(cell.iso)}
                          className={`rounded-xl border p-2 min-h-[72px] text-left flex flex-col justify-between transition-colors ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35'
                              : isToday
                                ? 'border-[var(--accent)]/50 bg-[var(--surface-2)]/80'
                                : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/30 hover:bg-[var(--surface-2)]/60'
                          } ${!cell.inMonth ? 'opacity-40' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`text-xs font-mono-tabular font-semibold ${
                                isToday ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {cell.dayNum}
                            </span>
                            {count > 0 && (
                              <span
                                className={`text-[10px] font-mono-tabular font-bold px-1.5 rounded-md ${
                                  hasOverdue
                                    ? 'bg-[#EF4444]/15 text-[#EF4444]'
                                    : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                }`}
                              >
                                {count}
                              </span>
                            )}
                          </div>

                          <div className="space-y-0.5">
                            {(cell.data?.items ?? []).slice(0, 2).map((it) => (
                              <div key={it.id} className="flex items-center gap-1 text-[10px] truncate">
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: it.subject_color || 'var(--accent)' }}
                                />
                                <span className="truncate">{it.title}</span>
                              </div>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Day Detail Sidebar */}
                <section className="rounded-[22px] liquid-glass p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-[var(--text-tertiary)] uppercase tracking-wide font-semibold">
                        Revisões do dia
                      </div>
                      <h3 className="text-base font-display font-bold font-mono-tabular">
                        {selectedCalendarDate ? formatDateBR(selectedCalendarDate) : 'Selecione um dia'}
                      </h3>
                    </div>
                    <CalendarIcon className="w-4 h-4 text-[var(--accent)]" />
                  </div>

                  {selectedDayItems.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--surface-2)]/60 p-5 text-center space-y-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Nenhuma revisão agendada para esta data.
                      </p>
                      <button
                        type="button"
                        onClick={() => openCreateModal()}
                        className="px-3.5 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
                      >
                        + Adicionar conteúdo
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedDayItems.map((it) => (
                        <div
                          key={it.id}
                          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/60 p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: it.subject_color || 'var(--accent)' }}
                                />
                                <span className="truncate">{it.subject_name || 'Sem matéria'}</span>
                              </div>
                              <div className="text-xs font-bold mt-0.5">{it.title}</div>
                            </div>
                            <span className="text-xs font-mono-tabular font-bold text-[var(--accent)] shrink-0">
                              {it.last_accuracy_pct}%
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openLogModal(it)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold"
                            >
                              Registrar lista
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSyncSchedule(it)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] text-[11px] font-medium"
                            >
                              {it.linked_schedule_entry_id ? 'Reencaixar Cronograma' : 'Ir p/ Cronograma'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: TODOS OS CONTEÚDOS (HISTÓRICO, ANEXOS E AJUSTES)        */}
          {/* ============================================================== */}
          {activeTab === 'all' && (
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="rounded-[18px] liquid-glass p-3.5 flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar assunto, matéria ou anotação..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                  />
                </div>

                <div className="w-48">
                  <LiquidSelect
                    value={subjectFilter}
                    onChange={setSubjectFilter}
                    options={[
                      { value: 'all', label: 'Todas as matérias' },
                      ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                    ]}
                  />
                </div>

                <div className="w-40">
                  <LiquidSelect
                    value={statusFilter}
                    onChange={(v) => setStatusFilter(v as 'all' | ContentReviewStatus)}
                    options={[
                      { value: 'all', label: 'Todos status' },
                      { value: 'ativo', label: 'Ativos' },
                      { value: 'pausado', label: 'Pausados' },
                      { value: 'concluido', label: 'Concluídos' },
                    ]}
                  />
                </div>
              </div>

              {filteredItems.length === 0 ? (
                <div className="rounded-[20px] liquid-glass p-8 text-center text-xs text-[var(--text-secondary)]">
                  Nenhum assunto encontrado com os filtros atuais.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredItems.map((item) => {
                    const expanded = Boolean(expandedIds[item.id]);
                    const tier = getPerformanceTierBadge(item.last_accuracy_pct);
                    const feelingMeta = CONTENT_FEELING_META[item.last_feeling] ?? CONTENT_FEELING_META.bom;

                    return (
                      <div key={item.id} className="rounded-[20px] liquid-glass p-4 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                              {item.subject_name && (
                                <span className="inline-flex items-center gap-1.5 font-medium">
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: item.subject_color || 'var(--accent)' }}
                                  />
                                  {item.subject_name}
                                </span>
                              )}
                              {item.topic_incidence_label && (
                                <span className="text-[var(--text-tertiary)]">
                                  · {item.board || 'Edital'} ({item.topic_incidence_label})
                                </span>
                              )}
                              <span className="text-[var(--text-tertiary)]">·</span>
                              <span className="font-mono-tabular">
                                Próx. revisão: <strong className="text-[var(--text-primary)]">{formatDateBR(item.next_review_date)}</strong>
                              </span>
                              {item.status !== 'ativo' && (
                                <span className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] text-[10px] font-semibold uppercase">
                                  {item.status}
                                </span>
                              )}
                            </div>

                            <h3 className="text-sm sm:text-base font-display font-bold">{item.title}</h3>

                            <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-[var(--text-secondary)]">
                              <span>
                                {item.last_correct_questions}/{item.last_total_questions} acertos ({item.last_accuracy_pct}%)
                              </span>
                              <span>·</span>
                              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-sans font-semibold ${tier.toneClass}`}>
                                {tier.label}
                              </span>
                              <span>·</span>
                              <span className={`px-2 py-0.5 rounded-md border text-[11px] font-sans font-semibold ${feelingMeta.toneClass}`}>
                                {feelingMeta.label}
                              </span>
                              <span>·</span>
                              <span>Retenção {item.retrievability_pct}%</span>
                              <span>·</span>
                              <span>Intervalo {item.interval_days}d</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openLogModal(item)}
                              className="px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                            >
                              Nova rodada
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSyncSchedule(item)}
                              title="Encaixar no Cronograma Semanal"
                              className="p-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--accent)]"
                            >
                              <CalendarRange className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Editar assunto"
                              className="p-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleStatus(item, item.status === 'pausado' ? 'ativo' : 'pausado')
                              }
                              title={item.status === 'pausado' ? 'Reativar' : 'Pausar'}
                              className="p-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                            >
                              {item.status === 'pausado' ? (
                                <PlayCircle className="w-3.5 h-3.5 text-[#10B981]" />
                              ) : (
                                <PauseCircle className="w-3.5 h-3.5 text-[#F59E0B]" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteItem(item)}
                              title="Excluir"
                              className="p-2 rounded-xl bg-[var(--surface-2)] hover:text-[var(--semantic-error)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                              }
                              aria-label="Expandir detalhes, histórico e anexos"
                              className="p-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                            >
                              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-4">
                            {item.notes && (
                              <div className="rounded-xl bg-[var(--surface-2)]/65 p-3 text-xs text-[var(--text-secondary)]">
                                <strong className="text-[var(--text-primary)]">Anotações:</strong> {item.notes}
                              </div>
                            )}

                            {/* Attachments manager */}
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold flex items-center gap-1.5">
                                  <Paperclip className="w-3.5 h-3.5 text-[var(--accent)]" />
                                  Listas e arquivos anexados ({item.files.length})
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium cursor-pointer inline-flex items-center gap-1">
                                    <Upload className="w-3 h-3 text-[var(--accent)]" /> Enviar PDF / Imagem
                                    <input
                                      type="file"
                                      multiple
                                      accept=".pdf,image/png,image/jpeg,image/webp"
                                      className="hidden"
                                      onChange={(e) => {
                                        void handleUploadInlineFiles(item.id, e.target.files);
                                        e.target.value = '';
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setInlineLinkTargetId(inlineLinkTargetId === item.id ? null : item.id)
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium inline-flex items-center gap-1"
                                  >
                                    <LinkIcon className="w-3 h-3 text-[var(--accent)]" /> Anexar link
                                  </button>
                                </div>
                              </div>

                              {inlineLinkTargetId === item.id && (
                                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface-2)] p-2.5">
                                  <input
                                    type="url"
                                    value={inlineLinkUrl}
                                    onChange={(e) => setInlineLinkUrl(e.target.value)}
                                    placeholder="https://..."
                                    className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={inlineLinkName}
                                    onChange={(e) => setInlineLinkName(e.target.value)}
                                    placeholder="Nome da lista (opcional)"
                                    className="w-44 px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleAttachInlineLink(item.id)}
                                    className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                                  >
                                    Salvar link
                                  </button>
                                </div>
                              )}

                              {item.files.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {item.files.map((f) => (
                                    <div
                                      key={f.id}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--surface-2)] text-xs"
                                    >
                                      {f.external_url ? (
                                        <a
                                          href={f.external_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1 hover:underline"
                                        >
                                          <ExternalLink className="w-3 h-3 text-[var(--accent)]" />
                                          <span>{f.original_name}</span>
                                        </a>
                                      ) : (
                                        <ApiFileAnchor
                                          apiPath={`/api/files/content_review/${f.id}`}
                                          className="inline-flex items-center gap-1 hover:underline"
                                        >
                                          <FileText className="w-3 h-3 text-[var(--accent)]" />
                                          <span>{f.original_name}</span>
                                        </ApiFileAnchor>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteAttachment(item.id, f.id)}
                                        aria-label={`Remover anexo ${f.original_name}`}
                                        className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Round-by-round History */}
                            <div className="space-y-2">
                              <div className="text-xs font-semibold flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                                Histórico de rodadas ({item.recent_logs.length})
                              </div>
                              <div className="space-y-1.5">
                                {item.recent_logs.map((lg) => (
                                  <div
                                    key={lg.id}
                                    className="rounded-xl bg-[var(--surface-2)]/55 px-3 py-2 text-xs space-y-1"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
                                      <span>
                                        <strong>{formatDateBR(lg.reviewed_date)}</strong> · {lg.correct_questions}/{lg.total_questions} acertos ({lg.accuracy_pct}%) ·{' '}
                                        {CONTENT_FEELING_META[lg.feeling]?.label ?? lg.feeling}
                                      </span>
                                      <span className="text-[var(--text-secondary)]">
                                        Intervalo {lg.interval_after}d · Estabilidade {lg.stability_after}d · Próx. {formatDateBR(lg.next_review_date)}
                                      </span>
                                    </div>
                                    {lg.algorithm_reason && (
                                      <div className="text-[11px] text-[var(--text-tertiary)]">{lg.algorithm_reason}</div>
                                    )}
                                  </div>
                                ))}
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
        </>
      )}

      {/* ============================================================== */}
      {/* MODAL: CRIAR ASSUNTO / REGISTRAR RODADA DE LISTA               */}
      {/* ============================================================== */}
      <SpringModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel={modalMode === 'create' ? 'Novo assunto para revisão espaçada' : 'Registrar lista de revisão'}
        zIndexClass="z-[82]"
        backdropClassName="liquid-backdrop"
        panelClassName="w-full max-w-2xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-bold">
              {modalMode === 'create' ? 'Novo Assunto / Lista de Questões' : `Registrar Revisão · ${loggingItem?.title}`}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Informe quantas questões você fez, quantas acertou e o que achou do conteúdo para calcular o próximo lembrete.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            aria-label="Fechar modal"
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveModal} className="space-y-4">
          {modalMode === 'create' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Matéria</label>
                  <LiquidSelect
                    value={formSubjectId}
                    onChange={setFormSubjectId}
                    options={[
                      { value: '', label: 'Sem matéria específica' },
                      ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                    ]}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">
                    Puxar do Edital (ENEM / UniRV / UFG / FUVEST)
                  </label>
                  <TopicSelector
                    value={formSyllabusKey}
                    preferredArea={subjects.find((s) => String(s.id) === formSubjectId)?.area ?? null}
                    onChange={(key, topic) => {
                      setFormSyllabusKey(key);
                      if (topic) {
                        if (!formTitle.trim()) setFormTitle(topic.title);
                        const topicArea = matchTopicToEnemArea(topic);
                        const matchedSub = subjects.find((s) => s.area === topicArea);
                        if (matchedSub && !formSubjectId) {
                          setFormSubjectId(String(matchedSub.id));
                        }
                      }
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Assunto estudado</label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex.: Geometria Espacial — Prismas e Pirâmides"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
                />
              </div>
            </>
          )}

          {/* Question List Performance */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/55 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Desempenho na lista de questões</span>
              <span className="text-xs font-mono-tabular font-bold text-[var(--accent)]">
                {Math.round((Math.min(formTotalQ, formCorrectQ) / Math.max(1, formTotalQ)) * 100)}% de acerto ·{' '}
                {Math.max(0, formTotalQ - Math.min(formTotalQ, formCorrectQ))} erros
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-[var(--text-secondary)] block mb-1">Total de questões</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={formTotalQ}
                  onChange={(e) => {
                    const nextTotal = Math.max(1, Number(e.target.value) || 1);
                    setFormTotalQ(nextTotal);
                    if (formCorrectQ > nextTotal) setFormCorrectQ(nextTotal);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="text-[11px] text-[var(--text-secondary)] block mb-1">Quantas acertou</label>
                <input
                  type="number"
                  min={0}
                  max={formTotalQ}
                  value={formCorrectQ}
                  onChange={(e) => {
                    const nextCorrect = Math.max(0, Math.min(formTotalQ, Number(e.target.value) || 0));
                    setFormCorrectQ(nextCorrect);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
                />
              </div>
            </div>
          </div>

          {/* Feeling selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text-secondary)] block">
              O que você achou do conteúdo?
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {FEELING_ORDER.map((fKey) => {
                const meta = CONTENT_FEELING_META[fKey];
                const selected = formFeeling === fKey;
                return (
                  <button
                    key={fKey}
                    type="button"
                    onClick={() => setFormFeeling(fKey)}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      selected
                        ? `${meta.toneClass} ring-1 ring-current`
                        : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/60 hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <div className="text-xs font-bold">{meta.shortLabel}</div>
                    <div className="text-[10px] opacity-80 leading-tight mt-0.5">{meta.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Algorithm Output Preview */}
          <div className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/30 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                <BrainCircuit className="w-4 h-4" />
                <span>Previsão do Algoritmo (SM-2 + FSRS + Acurácia)</span>
              </div>
              <span className="text-xs font-mono-tabular font-bold">
                Próximo lembrete: {formatDateBR(activePreview.nextReviewDate)} (em {activePreview.intervalDays}{' '}
                {activePreview.intervalDays === 1 ? 'dia' : 'dias'})
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{activePreview.algorithmReason}</p>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
              <span>Estabilidade (S): {activePreview.stabilityDays}d</span>
              <span>·</span>
              <span>Dificuldade (D): {activePreview.difficultyScore}/10</span>
              <span>·</span>
              <span>Fator SM-2: {activePreview.easeFactor}</span>
            </div>
          </div>

          {/* Cronograma Integration */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/55 p-4 space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <div>
                  <div className="text-xs font-semibold">Encaixar automaticamente no Cronograma Semanal</div>
                  <div className="text-[11px] text-[var(--text-tertiary)]">
                    {scheduleSuggestion
                      ? `${scheduleSuggestion.reason} · ${formatDateBR(scheduleSuggestion.suggestedDate)} (${scheduleSuggestion.startTime}–${scheduleSuggestion.endTime})`
                      : 'Alinha com o dia em que você já estuda essa matéria na sua grade semanal.'}
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={formSyncSchedule}
                onChange={(e) => setFormSyncSchedule(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] shrink-0"
              />
            </label>

            {formSyncSchedule && (
              <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-3">
                <span className="text-[11px] text-[var(--text-secondary)]">Data personalizada (opcional):</span>
                <div className="w-44">
                  <LiquidDatePicker value={formPreferredDate} onChange={setFormPreferredDate} />
                </div>
                {formPreferredDate && (
                  <button
                    type="button"
                    onClick={() => setFormPreferredDate('')}
                    className="text-[11px] text-[var(--accent)] hover:underline"
                  >
                    Usar sugestão automática
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Attach Study List (File or URL) */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/45 p-3.5 space-y-2.5">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-[var(--accent)]" />
              Anexar lista de estudos (opcional)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="url"
                value={formExternalUrl}
                onChange={(e) => setFormExternalUrl(e.target.value)}
                placeholder="Link da lista / Drive / site (https://...)"
                className="px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
              />
              <label className="px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-dashed border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs text-[var(--text-secondary)] cursor-pointer flex items-center justify-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                {formPendingFiles.length > 0
                  ? `${formPendingFiles.length} arquivo(s) selecionado(s)`
                  : 'Subir PDF ou imagem da lista'}
                <input
                  type="file"
                  multiple
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => setFormPendingFiles(Array.from(e.target.files || []))}
                />
              </label>
            </div>
            {formExternalUrl.trim() && (
              <input
                type="text"
                value={formExternalName}
                onChange={(e) => setFormExternalName(e.target.value)}
                placeholder="Nome do link (ex.: Lista Poliedro Geometria)"
                className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
              />
            )}
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">
              Observações / pontos que errou (opcional)
            </label>
            <textarea
              rows={2}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Ex.: Errei bastante relação de Euler e volume de tronco..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingForm
                ? 'Salvando...'
                : modalMode === 'create'
                  ? 'Programar revisão'
                  : 'Salvar rodada e reagendar'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ============================================================== */}
      {/* MODAL: EDITAR / REAGENDAR MANUALMENTE                          */}
      {/* ============================================================== */}
      <SpringModal
        open={Boolean(editModalItem)}
        onClose={() => setEditModalItem(null)}
        ariaLabel="Editar revisão de conteúdo"
        zIndexClass="z-[82]"
        backdropClassName="liquid-backdrop"
        panelClassName="w-full max-w-lg rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-display font-bold">Editar Assunto</h3>
          <button
            type="button"
            onClick={() => setEditModalItem(null)}
            aria-label="Fechar edição"
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveEdit} className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Assunto</label>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Matéria</label>
              <LiquidSelect
                value={editSubjectId}
                onChange={setEditSubjectId}
                options={[
                  { value: '', label: 'Sem matéria' },
                  ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                ]}
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Status</label>
              <LiquidSelect
                value={editStatus}
                onChange={(v) => setEditStatus(v as ContentReviewStatus)}
                options={[
                  { value: 'ativo', label: 'Ativo' },
                  { value: 'pausado', label: 'Pausado' },
                  { value: 'concluido', label: 'Concluído' },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Edital vinculado</label>
            <TopicSelector value={editSyllabusKey} onChange={(k) => setEditSyllabusKey(k)} />
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">
              Data da próxima revisão
            </label>
            <LiquidDatePicker value={editNextDate} onChange={setEditNextDate} />
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">Anotações</label>
            <textarea
              rows={2}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setEditModalItem(null)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingEdit ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
