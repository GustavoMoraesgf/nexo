import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Copy,
  Edit3,
  Layers,
  MinusCircle,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { addDaysISO, formatDateShortBR } from '../shared/rules';
import {
  INTERVALO_DURATION_PRESETS_MIN,
  TEMPO_DURATION_PRESETS_MIN,
  WEEKLY_DAYS_META,
  WEEKLY_PRIORITY_META,
  formatDurationHM,
  getAllBlockTypeOptions,
  getMondayOfWeekISO,
  numberTempoItems,
  resolveBlockTypeMeta,
  sortTempoItems,
} from '../shared/weeklySchedule';
import type {
  StudyFrontRecord,
  Subject,
  WeeklyBlockPriority,
  WeeklyBlockType,
  WeeklyEntryStatus,
  WeeklyTempoEntry,
  WeeklyTempoKind,
  WeeklyTempoPayload,
  WeeklyTempoTemplate,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { LiquidSelect } from './LiquidSelect';
import { SegmentedPills, SpringModal } from './MotionPrimitives';

type TempoViewMode = 'week' | 'template';

const TEMPO_COLOR_SWATCHES = [
  '#3B82F6',
  '#EA6A12',
  '#8B5CF6',
  '#10B981',
  '#0D9488',
  '#D97706',
  '#EC4899',
  '#EF4444',
  '#64748B',
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#3B82F6').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(59, 130, 246, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface WeeklyTempoBoardProps {
  subjects: Subject[];
  fronts: StudyFrontRecord[];
}

export function WeeklyTempoBoard({ subjects, fronts }: WeeklyTempoBoardProps) {
  const { pushToast, dataVersion, bumpData } = useAppStore();

  const [viewMode, setViewMode] = useState<TempoViewMode>('week');
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>(() =>
    getMondayOfWeekISO(new Date().toISOString().slice(0, 10))
  );
  const [payload, setPayload] = useState<WeeklyTempoPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Add / Edit Tempo or Intervalo Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingIsEntry, setEditingIsEntry] = useState(false);
  const [modalKind, setModalKind] = useState<WeeklyTempoKind>('tempo');
  const [modalTitle, setModalTitle] = useState('');
  const [modalDurationMin, setModalDurationMin] = useState<number>(60);
  const [modalCustomMin, setModalCustomMin] = useState<string>('60');
  const [modalDays, setModalDays] = useState<number[]>([1]);
  const [modalBlockType, setModalBlockType] = useState<WeeklyBlockType>('study');
  const [modalSubjectId, setModalSubjectId] = useState<string>('');
  const [modalFrontId, setModalFrontId] = useState<string>('');
  const [modalColor, setModalColor] = useState('#3B82F6');
  const [modalPriority, setModalPriority] = useState<WeeklyBlockPriority>('normal');
  const [modalNotes, setModalNotes] = useState('');
  const [modalScope, setModalScope] = useState<TempoViewMode>('week');
  const [saving, setSaving] = useState(false);
  const lastAutoTitleRef = useRef<string>('');

  // Feedback / Reschedule Modal (week mode)
  const [feedbackEntry, setFeedbackEntry] = useState<WeeklyTempoEntry | null>(null);
  const [fbStatus, setFbStatus] = useState<WeeklyEntryStatus>('done');
  const [fbActualMin, setFbActualMin] = useState<string>('');
  const [fbNote, setFbNote] = useState<string>('');
  const [fbAutoReschedule, setFbAutoReschedule] = useState(true);
  const [fbTargetDay, setFbTargetDay] = useState<number>(2);
  const [savingFeedback, setSavingFeedback] = useState(false);

  // Copy Day Modal
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceDay, setCopySourceDay] = useState<number>(1);
  const [copyTargetDays, setCopyTargetDays] = useState<number[]>([2, 3]);
  const [copying, setCopying] = useState(false);

  // Clear All / Reset Modals
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [clearing, setClearing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<WeeklyTempoPayload>(
        `/weekly-schedule/tempo?weekStart=${encodeURIComponent(selectedWeekStart)}`
      );
      setPayload(data);
    } catch {
      pushToast({ message: 'Erro ao carregar Cronograma por Tempo.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, selectedWeekStart]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const activeItems = useMemo(() => {
    if (!payload) return [];
    const list: Array<WeeklyTempoEntry | WeeklyTempoTemplate> =
      viewMode === 'week'
        ? payload.entries
        : payload.templates.filter((t) => Number(t.active) === 1);
    return sortTempoItems(list);
  }, [payload, viewMode]);

  const tempoNumbersMap = useMemo(() => numberTempoItems(activeItems), [activeItems]);

  const activeSummary = useMemo(() => {
    if (!payload) return null;
    return viewMode === 'week' ? payload.summary : payload.templateSummary;
  }, [payload, viewMode]);

  const allBlockTypeOptions = useMemo(
    () => getAllBlockTypeOptions(payload?.customBlockTypes ?? []),
    [payload?.customBlockTypes]
  );

  const itemsByDay = useMemo(() => {
    const map = new Map<number, Array<WeeklyTempoEntry | WeeklyTempoTemplate>>();
    for (let d = 1; d <= 7; d++) map.set(d, []);
    for (const item of activeItems) {
      const list = map.get(item.day_of_week);
      if (list) list.push(item);
    }
    return map;
  }, [activeItems]);

  const hasTempChanges = useMemo(() => {
    if (!payload) return false;
    return payload.entries.some(
      (e) =>
        e.rescheduled_from_id !== null ||
        e.template_id === null ||
        e.status !== 'pending' ||
        e.feedback_note !== null
    );
  }, [payload]);

  const openCreateModal = (dayOfWeek = 1, kind: WeeklyTempoKind = 'tempo') => {
    setEditingId(null);
    setEditingIsEntry(false);
    setModalKind(kind);
    setModalScope(viewMode);
    setModalDays([dayOfWeek]);
    const defaultDur = kind === 'intervalo' ? 15 : 60;
    setModalDurationMin(defaultDur);
    setModalCustomMin(String(defaultDur));
    setModalBlockType('study');
    setModalSubjectId('');
    setModalFrontId('');
    setModalColor(kind === 'intervalo' ? '#64748B' : '#3B82F6');
    setModalPriority('normal');
    setModalNotes('');
    const initTitle = kind === 'intervalo' ? 'Intervalo / Pausa' : '';
    lastAutoTitleRef.current = initTitle;
    setModalTitle(initTitle);
    setModalOpen(true);
  };

  const openEditModal = (item: WeeklyTempoEntry | WeeklyTempoTemplate) => {
    setEditingId(item.id);
    setEditingIsEntry(viewMode === 'week');
    setModalScope(viewMode);
    setModalKind(item.kind);
    setModalTitle(item.title);
    lastAutoTitleRef.current = item.title;
    setModalDurationMin(item.duration_min);
    setModalCustomMin(String(item.duration_min));
    setModalDays([item.day_of_week]);
    setModalBlockType(item.block_type);
    setModalSubjectId(item.subject_id ? String(item.subject_id) : '');
    setModalFrontId(item.front_id ? String(item.front_id) : '');
    setModalColor(item.color || item.subject_color || '#3B82F6');
    setModalPriority(item.priority || 'normal');
    setModalNotes(item.notes || '');
    setModalOpen(true);
  };

  const handleKindChange = (nextKind: WeeklyTempoKind) => {
    setModalKind(nextKind);
    if (nextKind === 'intervalo') {
      if (!modalTitle.trim() || modalTitle === lastAutoTitleRef.current) {
        setModalTitle('Intervalo / Pausa');
        lastAutoTitleRef.current = 'Intervalo / Pausa';
      }
      if (!editingId) {
        setModalDurationMin(15);
        setModalCustomMin('15');
        setModalColor('#64748B');
      }
    } else {
      if (modalTitle === 'Intervalo / Pausa') {
        setModalTitle('');
        lastAutoTitleRef.current = '';
      }
      if (!editingId) {
        setModalDurationMin(60);
        setModalCustomMin('60');
        setModalColor('#3B82F6');
      }
    }
  };

  const handleSubjectSelect = (nextSubId: string) => {
    setModalSubjectId(nextSubId);
    const sub = subjects.find((s) => String(s.id) === nextSubId);
    if (modalFrontId) {
      const f = fronts.find((fr) => String(fr.id) === modalFrontId);
      if (f && String(f.subject_id ?? '') !== nextSubId) {
        setModalFrontId('');
      }
    }
    if (sub) {
      setModalColor(sub.color);
      if (!modalTitle.trim() || modalTitle === lastAutoTitleRef.current) {
        setModalTitle(sub.name);
        lastAutoTitleRef.current = sub.name;
      }
    }
  };

  const handleFrontSelect = (nextFrontId: string) => {
    setModalFrontId(nextFrontId);
    const f = fronts.find((fr) => String(fr.id) === nextFrontId);
    if (!f) return;
    if (f.subject_id) setModalSubjectId(String(f.subject_id));
    setModalColor(f.color || f.subject_color || '#8B5CF6');
    const suggestedTitle = f.subject_name ? `${f.subject_name} — ${f.code}` : `${f.code} — ${f.name}`;
    if (!modalTitle.trim() || modalTitle === lastAutoTitleRef.current) {
      setModalTitle(suggestedTitle);
      lastAutoTitleRef.current = suggestedTitle;
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = modalTitle.trim();
    if (!title) {
      pushToast({ message: 'Informe um título para este tempo.', tone: 'warning' });
      return;
    }
    const dur = Math.max(5, Math.min(720, Math.round(Number(modalCustomMin) || modalDurationMin || 60)));
    setSaving(true);
    try {
      const subIdNum = modalKind === 'tempo' && modalSubjectId ? Number(modalSubjectId) : null;
      const frontIdNum = modalKind === 'tempo' && modalFrontId ? Number(modalFrontId) : null;
      const bodyPayload = {
        kind: modalKind,
        title,
        duration_min: dur,
        block_type: modalKind === 'intervalo' ? 'other' : modalBlockType,
        subject_id: subIdNum,
        front_id: frontIdNum,
        color: modalColor,
        priority: modalPriority,
        notes: modalNotes.trim() || null,
      };

      if (editingId) {
        const endpoint = editingIsEntry
          ? `/weekly-schedule/tempo/entries/${editingId}`
          : `/weekly-schedule/tempo/templates/${editingId}`;
        await api.patch(endpoint, {
          ...bodyPayload,
          day_of_week: modalDays[0] ?? 1,
        });
        pushToast({ message: 'Tempo atualizado!', tone: 'success' });
      } else if (modalScope === 'template') {
        await api.post('/weekly-schedule/tempo/templates', {
          ...bodyPayload,
          days_of_week: modalDays.length > 0 ? modalDays : [1],
        });
        pushToast({
          message:
            modalDays.length > 1
              ? `Adicionado em ${modalDays.length} dias da Semana Padrão!`
              : 'Adicionado à Semana Padrão!',
          tone: 'success',
        });
      } else {
        for (const day of modalDays.length > 0 ? modalDays : [1]) {
          await api.post('/weekly-schedule/tempo/entries', {
            ...bodyPayload,
            weekStart: payload?.weekStart || selectedWeekStart,
            day_of_week: day,
          });
        }
        pushToast({ message: 'Adicionado nesta semana!', tone: 'success' });
      }

      setModalOpen(false);
      bumpData();
      await loadData();
    } catch (err) {
      pushToast({
        message: err instanceof Error && err.message ? err.message : 'Erro ao salvar tempo.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (dayOfWeek: number, itemId: number, direction: -1 | 1) => {
    const dayItems = itemsByDay.get(dayOfWeek) ?? [];
    const idx = dayItems.findIndex((x) => x.id === itemId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= dayItems.length) return;

    const reordered = [...dayItems];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    const orderedIds = reordered.map((x) => x.id);

    try {
      if (viewMode === 'template') {
        await api.post('/weekly-schedule/tempo/templates/reorder', {
          day_of_week: dayOfWeek,
          orderedIds,
        });
      } else {
        await api.post('/weekly-schedule/tempo/entries/reorder', {
          weekStart: payload?.weekStart || selectedWeekStart,
          day_of_week: dayOfWeek,
          orderedIds,
        });
      }
      await loadData();
    } catch {
      pushToast({ message: 'Não foi possível reordenar.', tone: 'error' });
    }
  };

  const handleDelete = async (item: WeeklyTempoEntry | WeeklyTempoTemplate) => {
    try {
      if (viewMode === 'week') {
        await api.del(`/weekly-schedule/tempo/entries/${item.id}`);
        pushToast({ message: `"${item.title}" removido desta semana.`, tone: 'info' });
      } else {
        await api.del(`/weekly-schedule/tempo/templates/${item.id}`);
        pushToast({ message: `"${item.title}" removido da Semana Padrão.`, tone: 'info' });
      }
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao remover bloco.', tone: 'error' });
    }
  };

  const handleQuickDoneToggle = async (entry: WeeklyTempoEntry) => {
    const nextStatus: WeeklyEntryStatus = entry.status === 'done' ? 'pending' : 'done';
    try {
      await api.post(`/weekly-schedule/tempo/entries/${entry.id}/feedback`, {
        status: nextStatus,
        actual_minutes: nextStatus === 'done' ? entry.duration_min : null,
      });
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao atualizar status.', tone: 'error' });
    }
  };

  const openFeedback = (entry: WeeklyTempoEntry, initialStatus: WeeklyEntryStatus) => {
    setFeedbackEntry(entry);
    setFbStatus(initialStatus);
    setFbActualMin(
      entry.actual_minutes !== null && entry.actual_minutes !== undefined
        ? String(entry.actual_minutes)
        : initialStatus === 'done'
          ? String(entry.duration_min)
          : initialStatus === 'partial'
            ? String(Math.round(entry.duration_min / 2))
            : '0'
    );
    setFbNote(entry.feedback_note || '');
    setFbAutoReschedule(entry.day_of_week < 7);
    setFbTargetDay(entry.day_of_week < 7 ? entry.day_of_week + 1 : 7);
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackEntry) return;
    setSavingFeedback(true);
    try {
      const parsedMin = fbActualMin.trim() === '' ? null : Math.max(0, Math.round(Number(fbActualMin)));
      const res = await api.post<{
        entry: WeeklyTempoEntry;
        rescheduledEntry: WeeklyTempoEntry | null;
      }>(`/weekly-schedule/tempo/entries/${feedbackEntry.id}/feedback`, {
        status: fbStatus,
        feedback_note: fbNote.trim() || null,
        actual_minutes: Number.isFinite(parsedMin as number) ? parsedMin : null,
        autoReschedule: fbStatus === 'missed' ? fbAutoReschedule : false,
        ...(fbStatus === 'missed' && fbAutoReschedule ? { rescheduleDayOfWeek: fbTargetDay } : {}),
      });
      if (res.rescheduledEntry) {
        const dayLabel = WEEKLY_DAYS_META[res.rescheduledEntry.day_of_week - 1]?.label ?? '';
        pushToast({
          message: `"${feedbackEntry.title}" movido para ${dayLabel} nesta semana!`,
          tone: 'success',
        });
      } else {
        pushToast({ message: 'Registro atualizado!', tone: 'success' });
      }
      setFeedbackEntry(null);
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao registrar feedback.', tone: 'error' });
    } finally {
      setSavingFeedback(false);
    }
  };

  const handleCopyDaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targets = copyTargetDays.filter((d) => d !== copySourceDay);
    if (targets.length === 0) {
      pushToast({ message: 'Selecione ao menos um dia de destino diferente.', tone: 'warning' });
      return;
    }
    setCopying(true);
    try {
      const res = await api.post<{ ok: boolean; copied: number }>('/weekly-schedule/tempo/copy-day', {
        mode: viewMode,
        weekStart: payload?.weekStart || selectedWeekStart,
        sourceDay: copySourceDay,
        targetDays: targets,
      });
      setCopyModalOpen(false);
      pushToast({
        message: `${res.copied} bloco(s) copiado(s) para ${targets.length} dia(s)!`,
        tone: 'success',
      });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao copiar tempos do dia.', tone: 'error' });
    } finally {
      setCopying(false);
    }
  };

  const handleResetWeek = async () => {
    if (!payload) return;
    try {
      await api.post('/weekly-schedule/tempo/reset-week', { weekStart: payload.weekStart });
      setConfirmResetOpen(false);
      pushToast({ message: 'Semana por tempo restaurada ao padrão!', tone: 'success' });
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao restaurar semana.', tone: 'error' });
    }
  };

  const handleClearAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clearConfirmText.trim() !== 'APAGAR DADOS') return;
    setClearing(true);
    try {
      await api.post('/weekly-schedule/tempo/clear-all', {
        confirmText: clearConfirmText.trim(),
        scope: 'all',
        weekStart: payload?.weekStart || selectedWeekStart,
      });
      setClearModalOpen(false);
      setClearConfirmText('');
      pushToast({ message: 'Cronograma por Tempo limpo com sucesso.', tone: 'info' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao limpar cronograma por tempo.', tone: 'error' });
    } finally {
      setClearing(false);
    }
  };

  const subjectOptions = useMemo(
    () => [
      { value: '', label: 'Sem matéria vinculada' },
      ...subjects.map((s) => ({
        value: String(s.id),
        label: s.name,
        dotColor: s.color,
        sublabel: s.area,
      })),
    ],
    [subjects]
  );

  const filteredFronts = useMemo(() => {
    if (!modalSubjectId) return fronts;
    return fronts.filter((f) => String(f.subject_id ?? '') === modalSubjectId);
  }, [fronts, modalSubjectId]);

  const frontOptions = useMemo(
    () => [
      {
        value: '',
        label: filteredFronts.length > 0 ? 'Selecionar frente...' : 'Nenhuma frente disponível',
      },
      ...filteredFronts.map((f) => ({
        value: String(f.id),
        label: modalSubjectId
          ? `${f.code} — ${f.name}`
          : `${f.subject_name ? `${f.subject_name} · ` : ''}${f.code} — ${f.name}`,
        dotColor: f.color || f.subject_color || '#8B5CF6',
        sublabel: `${f.topics_count} tópico(s) · ${f.progress_pct}%`,
      })),
    ],
    [filteredFronts, modalSubjectId]
  );

  const blockTypeOptions = useMemo(
    () =>
      allBlockTypeOptions.map((opt) => ({
        value: opt.key,
        label: opt.label,
        dotColor: opt.defaultColor,
      })),
    [allBlockTypeOptions]
  );

  const priorityOptions = useMemo(
    () =>
      (Object.keys(WEEKLY_PRIORITY_META) as WeeklyBlockPriority[]).map((key) => ({
        value: key,
        label: WEEKLY_PRIORITY_META[key],
      })),
    []
  );

  const durationPresets = modalKind === 'intervalo' ? INTERVALO_DURATION_PRESETS_MIN : TEMPO_DURATION_PRESETS_MIN;

  return (
    <div className="space-y-5">
      {/* ==================== ACTION BAR ==================== */}
      <div className="no-print space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openCreateModal(1, 'tempo')}
              className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap shrink-0 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar tempo</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateModal(1, 'intervalo')}
              className="px-3.5 py-2 rounded-full liquid-glass text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
            >
              <Coffee className="w-4 h-4 text-[var(--accent)]" />
              <span>Adicionar intervalo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCopySourceDay(1);
                setCopyTargetDays([2, 3]);
                setCopyModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-full liquid-glass text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
            >
              <Copy className="w-4 h-4 text-[var(--accent)]" />
              <span>Copiar dia</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-full liquid-glass text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4 text-[var(--accent)]" />
              <span>Imprimir / PDF</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setClearConfirmText('');
                setClearModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-full liquid-glass border border-[var(--semantic-error)]/30 text-[var(--semantic-error)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--semantic-error)]/10 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              <span>Limpar grade</span>
            </button>
          </div>
        </div>

        {/* Mode & Week Bar */}
        <div className="rounded-[20px] liquid-glass p-3 sm:px-4 flex flex-wrap items-center justify-between gap-3">
          <SegmentedPills
            groupId="weekly-tempo-scope-mode"
            value={viewMode}
            onChange={(v) => setViewMode(v)}
            options={[
              { value: 'week', label: 'Execução da Semana' },
              { value: 'template', label: 'Semana Padrão (Fixa)' },
            ]}
            className="bg-[var(--surface-2)]/70 p-1 rounded-full"
          />

          {viewMode === 'week' && payload ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)]/80 p-1">
                <button
                  type="button"
                  aria-label="Semana anterior"
                  onClick={() => setSelectedWeekStart(addDaysISO(payload.weekStart, -7))}
                  className="p-1.5 rounded-full hover:bg-[var(--surface-3)] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWeekStart(getMondayOfWeekISO(payload.todayIso))}
                  className="px-2.5 py-1 rounded-full text-xs font-semibold hover:bg-[var(--surface-3)] transition-colors whitespace-nowrap"
                >
                  {payload.isCurrentWeek
                    ? 'Esta semana'
                    : `${formatDateShortBR(payload.weekStart)} – ${formatDateShortBR(payload.weekEnd)}`}
                </button>
                <button
                  type="button"
                  aria-label="Próxima semana"
                  onClick={() => setSelectedWeekStart(addDaysISO(payload.weekStart, 7))}
                  className="p-1.5 rounded-full hover:bg-[var(--surface-3)] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <span className="text-xs font-mono-tabular text-[var(--text-secondary)] px-1.5">
                {formatDateShortBR(payload.weekStart)} – {formatDateShortBR(payload.weekEnd)}
              </span>
              {hasTempChanges && (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Restaurar padrão</span>
                </button>
              )}
            </div>
          ) : (
            <div className="text-xs text-[var(--text-secondary)] flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>
                Sequência sem horários fixos: organize em 1º Tempo, Intervalo, 2º Tempo e a carga horária desejada.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ==================== SUMMARY KPI STRIP ==================== */}
      {activeSummary && (
        <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Estudo planejado</span>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {formatDurationHM(activeSummary.totalStudyMinutes)}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {activeSummary.totalTempos} tempo(s) · média {formatDurationHM(activeSummary.avgDailyStudyMinutes)}/dia
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pausas e intervalos</span>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {activeSummary.totalBreakMinutes > 0 ? formatDurationHM(activeSummary.totalBreakMinutes) : '0min'}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {activeSummary.totalBreaks} intervalo(s) programado(s)
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {viewMode === 'week' ? 'Aderência na semana' : 'Carga total com pausas'}
            </span>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {viewMode === 'week' && activeSummary.adherencePct !== null
                ? `${activeSummary.adherencePct}%`
                : formatDurationHM(activeSummary.totalStudyMinutes + activeSummary.totalBreakMinutes)}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {viewMode === 'week'
                ? `${activeSummary.doneTempos} feito(s) · ${activeSummary.missedTempos} não feito(s)`
                : 'Soma líquida + intervalos'}
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Matérias distintas</span>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {activeSummary.bySubject.filter((s) => s.key !== 'none').length}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] truncate">
              {activeSummary.bySubject[0]
                ? `Maior carga: ${activeSummary.bySubject[0].label}`
                : 'Adicione seu 1º Tempo'}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 7-DAY SEQUENCE BOARD ==================== */}
      <div className="no-print space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--text-tertiary)]">
          <span>
            Estude por sequência de blocos sem horário no relógio · reordene livremente com ↑ ↓ em cada dia.
          </span>
          {activeSummary && (
            <span className="font-mono-tabular text-[var(--text-secondary)] font-medium">
              {activeSummary.totalTempos} tempos · {formatDurationHM(activeSummary.totalStudyMinutes)} líquidos
            </span>
          )}
        </div>

        {loading && !payload ? (
          <div className="rounded-2xl liquid-glass p-12 text-center text-sm text-[var(--text-secondary)]">
            Carregando sequência semanal...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3 items-start">
            {WEEKLY_DAYS_META.map((dayMeta) => {
              const dayItems = itemsByDay.get(dayMeta.dayOfWeek) ?? [];
              const daySum = activeSummary?.days[dayMeta.dayOfWeek - 1];
              const dayDateIso = payload ? addDaysISO(payload.weekStart, dayMeta.dayOfWeek - 1) : '';
              const isToday = viewMode === 'week' && payload && dayDateIso === payload.todayIso;

              return (
                <div
                  key={`tempo-col-${dayMeta.dayOfWeek}`}
                  className={`rounded-2xl border bg-[var(--surface-1)]/80 backdrop-blur-md flex flex-col overflow-hidden transition-colors ${
                    isToday
                      ? 'border-[var(--accent)]/60 ring-1 ring-[var(--accent)]/25'
                      : 'border-[var(--border-hairline)]'
                  }`}
                >
                  {/* Day Header */}
                  <div
                    className={`px-3 py-2.5 border-b border-[var(--border-hairline)] ${
                      isToday ? 'bg-[var(--accent-soft)]/50' : 'bg-[var(--surface-2)]/55'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs sm:text-[13px] font-display font-bold truncate ${
                          isToday ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {dayMeta.label.replace('-feira', '')}
                      </span>
                      {isToday && (
                        <span className="text-[10px] font-semibold text-[var(--accent)] shrink-0">Hoje</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 mt-0.5 text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                      <span>{viewMode === 'week' && dayDateIso ? formatDateShortBR(dayDateIso) : dayMeta.shortLabel}</span>
                      <span className="font-semibold text-[var(--text-secondary)]">
                        {daySum && daySum.plannedStudyMinutes > 0
                          ? formatDurationHM(daySum.plannedStudyMinutes)
                          : 'Livre'}
                      </span>
                    </div>
                  </div>

                  {/* Ordered Blocks */}
                  <div className="p-2 space-y-2 min-h-[150px]">
                    {dayItems.length === 0 ? (
                      <div className="py-6 px-2 text-center text-[11px] text-[var(--text-tertiary)]">
                        Nenhum tempo definido
                      </div>
                    ) : (
                      dayItems.map((item, idx) => {
                        const numInfo = tempoNumbersMap.get(item.id);
                        const isBreak = item.kind === 'intervalo';
                        const entryObj = viewMode === 'week' ? (item as WeeklyTempoEntry) : null;
                        const isMissed = entryObj?.status === 'missed';
                        const isDone = entryObj?.status === 'done';
                        const isPartial = entryObj?.status === 'partial';
                        const colorHex = item.subject_color || item.color || '#3B82F6';
                        const typeMeta = resolveBlockTypeMeta(
                          item.block_type,
                          payload?.customBlockTypes ?? []
                        );

                        if (isBreak) {
                          return (
                            <div
                              key={`tempo-${item.id}`}
                              className="group rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--surface-2)]/45 px-2.5 py-2 transition-colors hover:bg-[var(--surface-2)]/80"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Coffee className="w-3 h-3 text-[var(--text-tertiary)] shrink-0" />
                                  <span className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
                                    {item.title || 'Intervalo'}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono-tabular font-semibold text-[var(--text-tertiary)] shrink-0">
                                  {formatDurationHM(item.duration_min)}
                                </span>
                              </div>
                              <div className="flex items-center justify-end gap-0.5 mt-1 opacity-75 group-hover:opacity-100">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => void handleMove(dayMeta.dayOfWeek, item.id, -1)}
                                  className="p-1 rounded hover:bg-[var(--surface-3)] disabled:opacity-30"
                                  title="Mover para cima"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === dayItems.length - 1}
                                  onClick={() => void handleMove(dayMeta.dayOfWeek, item.id, 1)}
                                  className="p-1 rounded hover:bg-[var(--surface-3)] disabled:opacity-30"
                                  title="Mover para baixo"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  className="p-1 rounded hover:bg-[var(--surface-3)]"
                                  title="Editar intervalo"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                  className="p-1 rounded text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10"
                                  title="Excluir"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={`tempo-${item.id}`}
                            className={`group rounded-xl border p-2.5 transition-all ${
                              isMissed ? 'opacity-60' : ''
                            }`}
                            style={{
                              backgroundColor: hexToRgba(colorHex, 0.12),
                              borderColor: hexToRgba(colorHex, 0.34),
                            }}
                          >
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <span
                                className="font-bold uppercase tracking-wider truncate"
                                style={{ color: colorHex }}
                              >
                                {numInfo?.label ?? 'Tempo'}
                              </span>
                              <span className="font-mono-tabular font-semibold px-1.5 py-0.5 rounded bg-[var(--surface-1)]/75 text-[var(--text-primary)] shrink-0">
                                {formatDurationHM(item.duration_min)}
                              </span>
                            </div>

                            <div className="mt-1 flex items-start gap-1.5">
                              <span
                                className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                                style={{ backgroundColor: colorHex }}
                              />
                              <div className="min-w-0 flex-1">
                                <div
                                  className={`text-xs font-semibold leading-snug ${
                                    isMissed ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                                  }`}
                                >
                                  {item.title}
                                </div>
                                <div className="text-[10px] text-[var(--text-secondary)] truncate mt-0.5">
                                  {item.front_code ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Layers className="w-2.5 h-2.5 shrink-0" />
                                      <span>
                                        {item.front_code}
                                        {item.subject_name ? ` · ${item.subject_name}` : ''}
                                      </span>
                                    </span>
                                  ) : item.subject_name ? (
                                    `${item.subject_name} · ${typeMeta.shortLabel}`
                                  ) : (
                                    typeMeta.shortLabel
                                  )}
                                </div>
                              </div>
                            </div>

                            {entryObj && (isDone || isPartial || isMissed || entryObj.rescheduled_from_id) && (
                              <div className="mt-1.5 text-[10px] font-medium flex flex-wrap items-center gap-1.5">
                                {isDone && (
                                  <span className="text-[var(--semantic-success)] inline-flex items-center gap-0.5">
                                    <Check className="w-3 h-3" /> Concluído
                                  </span>
                                )}
                                {isPartial && (
                                  <span className="text-[var(--semantic-warning)]">
                                    Parcial ({formatDurationHM(entryObj.actual_minutes ?? 0)})
                                  </span>
                                )}
                                {isMissed && <span className="text-[var(--semantic-error)]">Não realizado</span>}
                                {entryObj.rescheduled_from_day && (
                                  <span className="text-[var(--accent)]">
                                    · Remanejado de {WEEKLY_DAYS_META[entryObj.rescheduled_from_day - 1]?.shortLabel}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Controls row */}
                            <div className="flex items-center justify-between gap-1 mt-2 pt-1.5 border-t border-[var(--border-hairline)]/40">
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => void handleMove(dayMeta.dayOfWeek, item.id, -1)}
                                  className="p-1 rounded hover:bg-[var(--surface-2)]/80 disabled:opacity-30"
                                  title="Mover para cima"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === dayItems.length - 1}
                                  onClick={() => void handleMove(dayMeta.dayOfWeek, item.id, 1)}
                                  className="p-1 rounded hover:bg-[var(--surface-2)]/80 disabled:opacity-30"
                                  title="Mover para baixo"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                              </div>

                              <div className="flex items-center gap-0.5">
                                {entryObj && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleQuickDoneToggle(entryObj)}
                                      className={`p-1 rounded transition-colors ${
                                        isDone
                                          ? 'bg-[var(--semantic-success)]/20 text-[var(--semantic-success)]'
                                          : 'hover:bg-[var(--surface-2)]/80 text-[var(--text-secondary)]'
                                      }`}
                                      title={isDone ? 'Desmarcar concluído' : 'Marcar como concluído'}
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openFeedback(entryObj, 'missed')}
                                      className="p-1 rounded hover:bg-[var(--semantic-error)]/15 text-[var(--text-secondary)] hover:text-[var(--semantic-error)]"
                                      title="Parcial / Não fiz / Reagendar"
                                    >
                                      <MinusCircle className="w-3 h-3" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  className="p-1 rounded hover:bg-[var(--surface-2)]/80 text-[var(--text-secondary)]"
                                  title="Editar tempo"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(item)}
                                  className="p-1 rounded hover:bg-[var(--semantic-error)]/15 text-[var(--semantic-error)]"
                                  title="Excluir"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Quick Add Footer */}
                  <div className="p-2 pt-0 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => openCreateModal(dayMeta.dayOfWeek, 'tempo')}
                      className="px-2 py-1.5 rounded-xl bg-[var(--surface-2)]/65 hover:bg-[var(--surface-2)] text-[11px] font-semibold inline-flex items-center justify-center gap-1 text-[var(--text-primary)] transition-colors"
                    >
                      <Plus className="w-3 h-3 text-[var(--accent)]" />
                      <span>Tempo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal(dayMeta.dayOfWeek, 'intervalo')}
                      className="px-2 py-1.5 rounded-xl bg-[var(--surface-2)]/40 hover:bg-[var(--surface-2)] text-[11px] font-medium inline-flex items-center justify-center gap-1 text-[var(--text-secondary)] transition-colors"
                    >
                      <Coffee className="w-3 h-3" />
                      <span>Pausa</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ==================== PRINTABLE PDF VIEW ==================== */}
      {payload && (
        <section className="hidden print:block text-gray-900 space-y-3">
          <div className="border-b-2 border-gray-800 pb-2 flex items-end justify-between">
            <div>
              <h1 className="text-lg font-bold">Cronograma Semanal por Tempo</h1>
              <p className="text-xs text-gray-600">
                {viewMode === 'template'
                  ? 'Semana Padrão Fixa (por blocos de tempo)'
                  : `Semana de ${formatDateShortBR(payload.weekStart)} a ${formatDateShortBR(payload.weekEnd)}`}
              </p>
            </div>
            {activeSummary && (
              <div className="text-xs font-mono-tabular font-semibold">
                {activeSummary.totalTempos} tempos · {formatDurationHM(activeSummary.totalStudyMinutes)} líquidos
              </div>
            )}
          </div>
          <div className="grid grid-cols-7 gap-2 text-[10px]">
            {WEEKLY_DAYS_META.map((dayMeta) => {
              const dayItems = itemsByDay.get(dayMeta.dayOfWeek) ?? [];
              return (
                <div key={`print-tempo-${dayMeta.dayOfWeek}`} className="border border-gray-400 p-1.5 space-y-1">
                  <div className="font-bold border-b border-gray-300 pb-1">
                    {dayMeta.label.replace('-feira', '')}
                  </div>
                  {dayItems.length === 0 ? (
                    <div className="text-gray-400">—</div>
                  ) : (
                    dayItems.map((it) => {
                      const info = tempoNumbersMap.get(it.id);
                      return (
                        <div key={`print-it-${it.id}`} className="border border-gray-300 p-1 rounded">
                          <div className="font-bold">
                            {info?.label}: {formatDurationHM(it.duration_min)}
                          </div>
                          <div>{it.title}</div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== MODAL: ADD / EDIT TEMPO OR INTERVALO ==================== */}
      <SpringModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel={editingId ? 'Editar bloco no cronograma por tempo' : 'Adicionar bloco no cronograma por tempo'}
        panelClassName="w-full max-w-lg rounded-[26px] liquid-modal max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSave} className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="tempo-modal-title" className="text-lg font-display font-bold">
                {editingId
                  ? modalKind === 'intervalo'
                    ? 'Editar Intervalo'
                    : 'Editar Tempo de Estudo'
                  : modalKind === 'intervalo'
                    ? 'Adicionar Intervalo'
                    : 'Adicionar Tempo de Estudo'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Defina quanto tempo quer dedicar sem depender de hora marcada no relógio.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!editingId && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleKindChange('tempo')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all inline-flex items-center justify-center gap-1.5 ${
                  modalKind === 'tempo'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/60 text-[var(--text-secondary)]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Tempo de Estudo</span>
              </button>
              <button
                type="button"
                onClick={() => handleKindChange('intervalo')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all inline-flex items-center justify-center gap-1.5 ${
                  modalKind === 'intervalo'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/60 text-[var(--text-secondary)]'
                }`}
              >
                <Coffee className="w-3.5 h-3.5" />
                <span>Intervalo / Pausa</span>
              </button>
            </div>
          )}

          {modalKind === 'tempo' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">Tipo de bloco</label>
                <LiquidSelect
                  value={modalBlockType}
                  onChange={(v) => setModalBlockType(v as WeeklyBlockType)}
                  options={blockTypeOptions}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">Matéria</label>
                <LiquidSelect
                  value={modalSubjectId}
                  onChange={handleSubjectSelect}
                  options={subjectOptions}
                />
              </div>
            </div>
          )}

          {modalKind === 'tempo' && (modalBlockType === 'front' || fronts.length > 0) && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Vincular Frente (opcional)
              </label>
              <LiquidSelect
                value={modalFrontId}
                onChange={handleFrontSelect}
                options={frontOptions}
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              {modalKind === 'intervalo' ? 'Descrição da pausa' : 'Título do tempo'}
            </label>
            <input
              type="text"
              value={modalTitle}
              onChange={(e) => setModalTitle(e.target.value)}
              placeholder={
                modalKind === 'intervalo'
                  ? 'Ex: Intervalo · Café / Descanso'
                  : 'Ex: Biologia — Genética / Lista ENEM'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent)]"
              required
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Duração do bloco</label>
              <span className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
                {formatDurationHM(Number(modalCustomMin) || modalDurationMin)}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {durationPresets.map((mins) => {
                const active = Number(modalCustomMin) === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setModalDurationMin(mins);
                      setModalCustomMin(String(mins));
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {formatDurationHM(mins)}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-[var(--text-tertiary)]">Ou minutos exatos:</span>
              <input
                type="number"
                min={5}
                max={720}
                value={modalCustomMin}
                onChange={(e) => {
                  setModalCustomMin(e.target.value);
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 5) setModalDurationMin(n);
                }}
                className="w-24 px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
              />
            </div>
          </div>

          {/* Days Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              {editingId ? 'Dia da semana' : 'Repetir nos dias'}
            </label>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKLY_DAYS_META.map((d) => {
                const selected = modalDays.includes(d.dayOfWeek);
                return (
                  <button
                    key={d.dayOfWeek}
                    type="button"
                    onClick={() => {
                      if (editingId) {
                        setModalDays([d.dayOfWeek]);
                      } else {
                        setModalDays((prev) =>
                          prev.includes(d.dayOfWeek)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== d.dayOfWeek)
                              : prev
                            : [...prev, d.dayOfWeek]
                        );
                      }
                    }}
                    className={`py-2 rounded-xl text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:bg-[var(--surface-3)]'
                    }`}
                  >
                    {d.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {modalKind === 'tempo' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">Prioridade</label>
                <LiquidSelect
                  value={modalPriority}
                  onChange={(v) => setModalPriority(v as WeeklyBlockPriority)}
                  options={priorityOptions}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">Cor de destaque</label>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {TEMPO_COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setModalColor(hex)}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        modalColor.toLowerCase() === hex.toLowerCase()
                          ? 'scale-110 ring-2 ring-offset-2 ring-[var(--accent)]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {!editingId && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-2)]/60 px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">Salvar em:</span>
              <div className="inline-flex rounded-lg bg-[var(--surface-1)] p-0.5">
                <button
                  type="button"
                  onClick={() => setModalScope('week')}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    modalScope === 'week' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Só esta semana
                </button>
                <button
                  type="button"
                  onClick={() => setModalScope('template')}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    modalScope === 'template' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Semana Padrão
                </button>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Observações (opcional)</label>
            <textarea
              rows={2}
              value={modalNotes}
              onChange={(e) => setModalNotes(e.target.value)}
              placeholder="Meta de questões, capítulo ou foco do bloco..."
              className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-95 disabled:opacity-60"
            >
              {saving ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Adicionar'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== MODAL: FEEDBACK & REAGENDAR ==================== */}
      <SpringModal
        open={Boolean(feedbackEntry)}
        onClose={() => setFeedbackEntry(null)}
        ariaLabel="Registrar execução do tempo"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal max-h-[90vh] overflow-y-auto"
      >
        {feedbackEntry && (
          <form onSubmit={handleSubmitFeedback} className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="tempo-feedback-title" className="text-base font-display font-bold">
                  Registrar execução · {feedbackEntry.title}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Planejado: {formatDurationHM(feedbackEntry.duration_min)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackEntry(null)}
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { val: 'done', label: 'Feito' },
                  { val: 'partial', label: 'Parcial' },
                  { val: 'missed', label: 'Não fiz' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => {
                    setFbStatus(opt.val);
                    if (opt.val === 'done') setFbActualMin(String(feedbackEntry.duration_min));
                    else if (opt.val === 'partial') setFbActualMin(String(Math.round(feedbackEntry.duration_min / 2)));
                    else setFbActualMin('0');
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    fbStatus === opt.val
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {fbStatus !== 'missed' && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Minutos efetivamente estudados
                </label>
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={fbActualMin}
                  onChange={(e) => setFbActualMin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
                />
              </div>
            )}

            {fbStatus === 'missed' && (
              <div className="rounded-xl bg-[var(--surface-2)]/70 p-3 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fbAutoReschedule}
                    onChange={(e) => setFbAutoReschedule(e.target.checked)}
                    className="rounded accent-[var(--accent)]"
                  />
                  <span>Reagendar este tempo para outro dia desta semana</span>
                </label>
                {fbAutoReschedule && (
                  <LiquidSelect
                    value={String(fbTargetDay)}
                    onChange={(v) => setFbTargetDay(Number(v))}
                    options={WEEKLY_DAYS_META.map((d) => ({
                      value: String(d.dayOfWeek),
                      label: d.label,
                    }))}
                  />
                )}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Nota rápida (opcional)</label>
              <input
                type="text"
                value={fbNote}
                onChange={(e) => setFbNote(e.target.value)}
                placeholder="Ex: Faltou finalizar 5 questões..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFeedbackEntry(null)}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--surface-2)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingFeedback}
                className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)]"
              >
                {savingFeedback ? 'Salvando...' : 'Confirmar'}
              </button>
            </div>
          </form>
        )}
      </SpringModal>

      {/* ==================== MODAL: COPY DAY ==================== */}
      <SpringModal
        open={copyModalOpen}
        onClose={() => setCopyModalOpen(false)}
        ariaLabel="Copiar sequência de um dia"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleCopyDaySubmit} className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 id="tempo-copy-title" className="text-base font-display font-bold">
                Copiar sequência de um dia
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Replique os tempos e intervalos de um dia inteiro para outros dias da semana.
              </p>
            </div>
            <button type="button" onClick={() => setCopyModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Copiar de:</label>
            <LiquidSelect
              value={String(copySourceDay)}
              onChange={(v) => setCopySourceDay(Number(v))}
              options={WEEKLY_DAYS_META.map((d) => ({
                value: String(d.dayOfWeek),
                label: `${d.label} (${(itemsByDay.get(d.dayOfWeek) ?? []).length} blocos)`,
              }))}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">Para os dias:</label>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKLY_DAYS_META.map((d) => {
                const disabled = d.dayOfWeek === copySourceDay;
                const active = !disabled && copyTargetDays.includes(d.dayOfWeek);
                return (
                  <button
                    key={`copy-tgt-${d.dayOfWeek}`}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setCopyTargetDays((prev) =>
                        prev.includes(d.dayOfWeek)
                          ? prev.filter((x) => x !== d.dayOfWeek)
                          : [...prev, d.dayOfWeek]
                      )
                    }
                    className={`py-2 rounded-xl text-xs font-semibold transition-colors ${
                      disabled
                        ? 'opacity-30 bg-[var(--surface-2)] cursor-not-allowed'
                        : active
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {d.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCopyModalOpen(false)} className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--surface-2)]">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={copying}
              className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)]"
            >
              {copying ? 'Copiando...' : 'Copiar sequência'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== MODAL: RESET WEEK ==================== */}
      <SpringModal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        ariaLabel="Restaurar semana padrão do cronograma por tempo"
        panelClassName="w-full max-w-sm rounded-[26px] liquid-modal"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-2.5 text-[var(--accent)]">
            <CalendarDays className="w-5 h-5" />
            <h3 className="text-base font-display font-bold text-[var(--text-primary)]">
              Restaurar Semana Padrão?
            </h3>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Descarta ajustes manuais e remanejamentos desta semana no Cronograma por Tempo e restaura o modelo fixo.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmResetOpen(false)} className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--surface-2)]">
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleResetWeek()}
              className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-fg)]"
            >
              Restaurar
            </button>
          </div>
        </div>
      </SpringModal>

      {/* ==================== MODAL: CLEAR ALL ==================== */}
      <SpringModal
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        ariaLabel="Limpar cronograma por tempo"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal"
      >
        <form onSubmit={handleClearAll} className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-2xl bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-display font-bold text-[var(--semantic-error)]">
                Limpar Cronograma por Tempo
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Remove todos os tempos e intervalos salvos. O cronograma por horário não é afetado.
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Digite <span className="font-mono-tabular font-bold text-[var(--text-primary)]">APAGAR DADOS</span> em maiúsculo para confirmar:
            </label>
            <input
              type="text"
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="APAGAR DADOS"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono-tabular"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setClearModalOpen(false)} className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--surface-2)]">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={clearConfirmText.trim() !== 'APAGAR DADOS' || clearing}
              className="px-4 py-2 rounded-full text-xs font-semibold bg-[var(--semantic-error)] text-white disabled:opacity-40"
            >
              {clearing ? 'Limpando...' : 'Excluir tudo'}
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
