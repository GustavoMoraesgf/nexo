import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Copy,
  Edit3,
  Layers,
  MessageSquare,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  TableProperties,
  Tag,
  Trash2,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { addDaysISO, formatDateShortBR } from '../shared/rules';
import {
  WEEKLY_DAYS_META,
  WEEKLY_ENTRY_STATUS_META,
  WEEKLY_PRIORITY_META,
  buildScheduleTableGrid,
  computeBlockDurationMinutes,
  findNextAvailableSlotInWeek,
  formatDurationHM,
  generateTimeSlotsRange,
  getAllBlockTypeOptions,
  getMondayOfWeekISO,
  minutesToTimeStr,
  normalizeAndSortTimeSlots,
  parseTimeToMinutes,
  resolveBlockTypeMeta,
} from '../shared/weeklySchedule';
import type {
  StudyFrontRecord,
  StudyFrontsOverviewPayload,
  Subject,
  WeeklyBlockPriority,
  WeeklyBlockType,
  WeeklyCustomBlockType,
  WeeklyEntryStatus,
  WeeklyScheduleEntry,
  WeeklySchedulePayload,
  WeeklyScheduleTemplate,
  WeeklyTimeSlotRow,
} from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { LiquidSelect } from '../components/LiquidSelect';
import { LiquidTimePicker } from '../components/LiquidTimePicker';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { WeeklyTempoBoard } from '../components/WeeklyTempoBoard';

type ScheduleViewMode = 'week' | 'template';
type ScheduleMode = 'horario' | 'tempo';
type BlockModalScope = 'template' | 'week';

const SCHEDULE_COLOR_SWATCHES = [
  '#EA6A12',
  '#2563EB',
  '#0D9488',
  '#9333EA',
  '#D97706',
  '#16A34A',
  '#DC2626',
  '#EC4899',
  '#4F46E5',
  '#64748B',
];

const DURATION_QUICK_PRESETS = [
  { label: '45m', mins: 45 },
  { label: '1h', mins: 60 },
  { label: '1h30', mins: 90 },
  { label: '2h', mins: 120 },
  { label: '3h', mins: 180 },
  { label: '5h', mins: 300 },
  { label: '5h30', mins: 330 },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#EA6A12').replace('#', '').trim();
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
    return `rgba(234, 106, 18, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function slugifyCustomTypeKey(label: string): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `custom_${base || 'bloco'}_${Date.now().toString(36).slice(-4)}`;
}

export function WeeklySchedulePage() {
  const { settings, navigate, pushToast, dataVersion, bumpData } = useAppStore();

  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>(() => {
    try {
      return localStorage.getItem('nexo_schedule_mode') === 'tempo' ? 'tempo' : 'horario';
    } catch {
      return 'horario';
    }
  });
  const handleScheduleModeChange = (next: ScheduleMode) => {
    setScheduleMode(next);
    try {
      localStorage.setItem('nexo_schedule_mode', next);
    } catch {
      // ignore storage errors
    }
  };
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('week');
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>(() =>
    getMondayOfWeekISO(new Date().toISOString().slice(0, 10))
  );
  const [payload, setPayload] = useState<WeeklySchedulePayload | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [fronts, setFronts] = useState<StudyFrontRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Cell Inspector (for clicking a filled table cell)
  const [inspectedItem, setInspectedItem] = useState<WeeklyScheduleEntry | WeeklyScheduleTemplate | null>(null);

  // Create / Edit Cell Block Modal State
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<WeeklyScheduleEntry | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<WeeklyScheduleTemplate | null>(null);
  const [blockScope, setBlockScope] = useState<BlockModalScope>('template');
  const [blockTitle, setBlockTitle] = useState('');
  const [blockType, setBlockType] = useState<WeeklyBlockType>('study');
  const [blockDays, setBlockDays] = useState<number[]>([1]);
  const [blockStartTime, setBlockStartTime] = useState('08:00');
  const [blockEndTime, setBlockEndTime] = useState('09:00');
  const [blockSubjectId, setBlockSubjectId] = useState<string>('');
  const [blockFrontId, setBlockFrontId] = useState<string>('');
  const [blockColor, setBlockColor] = useState('#EA6A12');
  const [blockPriority, setBlockPriority] = useState<WeeklyBlockPriority>('normal');
  const [blockNotes, setBlockNotes] = useState('');
  const [savingBlock, setSavingBlock] = useState(false);
  const lastAutoTitleRef = useRef<string>('');

  // Inline quick-create custom block type inside cell modal
  const [inlineNewTypeOpen, setInlineNewTypeOpen] = useState(false);
  const [inlineTypeName, setInlineTypeName] = useState('');
  const [inlineTypeColor, setInlineTypeColor] = useState('#0D9488');

  // Time Slot Row Add / Edit Modal + Batch Table Generator
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [slotStart, setSlotStart] = useState('08:00');
  const [slotEnd, setSlotEnd] = useState('09:00');
  const [generatorModalOpen, setGeneratorModalOpen] = useState(false);
  const [genStart, setGenStart] = useState('07:00');
  const [genEnd, setGenEnd] = useState('22:00');
  const [genStep, setGenStep] = useState<string>('60');

  // Custom Block Types Manager Modal
  const [typesModalOpen, setTypesModalOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeShort, setNewTypeShort] = useState('');
  const [newTypeColor, setNewTypeColor] = useState('#4F46E5');
  const [newTypeDesc, setNewTypeDesc] = useState('');
  const [editingCustomTypeKey, setEditingCustomTypeKey] = useState<string | null>(null);

  // Feedback / Reschedule Modal State
  const [feedbackEntry, setFeedbackEntry] = useState<WeeklyScheduleEntry | null>(null);
  const [fbStatus, setFbStatus] = useState<WeeklyEntryStatus>('done');
  const [fbFocus, setFbFocus] = useState<number | null>(4);
  const [fbFatigue, setFbFatigue] = useState<number | null>(2);
  const [fbActualMin, setFbActualMin] = useState<string>('');
  const [fbNote, setFbNote] = useState('');
  const [fbRescheduleMode, setFbRescheduleMode] = useState<'auto' | 'manual' | 'none'>('auto');
  const [fbManualDay, setFbManualDay] = useState<number>(5);
  const [fbManualStart, setFbManualStart] = useState('16:00');
  const [fbManualEnd, setFbManualEnd] = useState('17:00');
  const [savingFeedback, setSavingFeedback] = useState(false);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Clear entire table (requiring uppercase APAGAR DADOS)
  const [clearTableModalOpen, setClearTableModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [clearingTable, setClearingTable] = useState(false);

  // Clipboard & Right-Click Context Menu
  const [copiedCellBlock, setCopiedCellBlock] = useState<{
    title: string;
    block_type: WeeklyBlockType;
    subject_id: number | null;
    front_id: number | null;
    syllabus_key: string | null;
    color: string;
    priority: WeeklyBlockPriority;
    notes: string | null;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    item?: WeeklyScheduleEntry | WeeklyScheduleTemplate | null;
  } | null>(null);

  // Excel-like click-hold drag-fill state
  const [dragFillState, setDragFillState] = useState<{
    originRowIdx: number;
    originDay: number;
    currentRowIdx: number;
    currentDay: number;
    sourceItem: WeeklyScheduleEntry | WeeklyScheduleTemplate;
  } | null>(null);
  const pendingDragRef = useRef<{
    originRowIdx: number;
    originDay: number;
    startX: number;
    startY: number;
    item: WeeklyScheduleEntry | WeeklyScheduleTemplate;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sched, subs, frontsOverview] = await Promise.all([
        api.get<WeeklySchedulePayload>(`/weekly-schedule?weekStart=${encodeURIComponent(selectedWeekStart)}`),
        api.get<Subject[]>('/subjects'),
        api.get<StudyFrontsOverviewPayload>('/study-fronts').catch(() => null),
      ]);
      setPayload(sched);
      setSubjects(subs.filter((s) => !s.deleted_at && !s.archived));
      setFronts((frontsOverview?.fronts ?? []).filter((f) => f.archived === 0));
    } catch {
      pushToast({ message: 'Não foi possível carregar o cronograma semanal.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [selectedWeekStart, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const customBlockTypes = useMemo(() => payload?.customBlockTypes ?? [], [payload]);
  const allBlockTypeOptions = useMemo(() => getAllBlockTypeOptions(customBlockTypes), [customBlockTypes]);
  const configuredTimeSlots = useMemo(() => payload?.timeSlots ?? [], [payload]);

  const formatFrontBlockTitle = (front: StudyFrontRecord): string => {
    const prefix = front.subject_name ? `${front.subject_name} — ` : '';
    return `${prefix}${front.code}${front.name ? `: ${front.name}` : ''}`;
  };

  const openCreateModal = useCallback(
    (
      defaultDay = 1,
      prefill?: {
        title?: string;
        startTime?: string;
        endTime?: string;
        blockType?: WeeklyBlockType;
        frontId?: number | null;
        subject?: { id?: number | null; name?: string; color?: string };
      }
    ) => {
      setEditingEntry(null);
      setEditingTemplate(null);
      setBlockScope('template');
      const matchedFront = prefill?.frontId ? fronts.find((f) => f.id === prefill.frontId) : undefined;
      const effectiveSubjectId = prefill?.subject?.id ?? matchedFront?.subject_id ?? null;
      const matchedSub = effectiveSubjectId ? subjects.find((s) => s.id === effectiveSubjectId) : undefined;
      const initialType: WeeklyBlockType = prefill?.blockType || (matchedFront ? 'front' : 'study');
      const initialTitle =
        prefill?.title ||
        (matchedFront
          ? formatFrontBlockTitle(matchedFront)
          : matchedSub
            ? matchedSub.name
            : '');
      lastAutoTitleRef.current = initialTitle;
      setBlockTitle(initialTitle);
      setBlockType(initialType);
      setBlockDays([defaultDay]);
      setBlockStartTime(prefill?.startTime || configuredTimeSlots[0]?.start_time || '08:00');
      setBlockEndTime(prefill?.endTime || configuredTimeSlots[0]?.end_time || '09:00');
      setBlockSubjectId(matchedSub ? String(matchedSub.id) : '');
      setBlockFrontId(matchedFront ? String(matchedFront.id) : '');
      setBlockColor(
        matchedFront?.color ||
          matchedSub?.color ||
          (initialType === 'front' ? '#8B5CF6' : '#EA6A12')
      );
      setBlockPriority('normal');
      setBlockNotes('');
      setInlineNewTypeOpen(false);
      setInlineTypeName('');
      setBlockModalOpen(true);
    },
    [subjects, fronts, configuredTimeSlots]
  );

  useEffect(() => {
    const onNewBlock = (ev: Event) => {
      const custom = ev as CustomEvent<{
        prefill?: {
          title?: string;
          blockType?: WeeklyBlockType;
          frontId?: number | null;
          subject?: { id?: number | null; name?: string; color?: string };
        };
      }>;
      openCreateModal(1, custom.detail?.prefill);
    };
    window.addEventListener('enemhub:new-schedule-block', onNewBlock);
    return () => window.removeEventListener('enemhub:new-schedule-block', onNewBlock);
  }, [openCreateModal]);

  useEffect(() => {
    if (loading) return;
    let rawFrontId: string | null = null;
    try {
      rawFrontId = window.sessionStorage.getItem('nexo:schedule-prefill-front-id');
      if (!rawFrontId) return;
      window.sessionStorage.removeItem('nexo:schedule-prefill-front-id');
    } catch {
      return;
    }
    const targetFrontId = Number(rawFrontId);
    if (!Number.isFinite(targetFrontId) || targetFrontId <= 0) return;
    const matched = fronts.find((f) => f.id === targetFrontId);
    if (matched) {
      openCreateModal(1, { blockType: 'front', frontId: matched.id });
    }
  }, [loading, fronts, openCreateModal]);

  const openEditEntryModal = (entry: WeeklyScheduleEntry) => {
    setInspectedItem(null);
    setEditingTemplate(null);
    setEditingEntry(entry);
    setBlockScope('week');
    lastAutoTitleRef.current = '';
    setBlockTitle(entry.title);
    setBlockType(entry.block_type);
    setBlockDays([entry.day_of_week]);
    setBlockStartTime(entry.start_time);
    setBlockEndTime(entry.end_time);
    setBlockSubjectId(entry.subject_id ? String(entry.subject_id) : '');
    setBlockFrontId(entry.front_id ? String(entry.front_id) : '');
    setBlockColor(entry.color || resolveBlockTypeMeta(entry.block_type, customBlockTypes).defaultColor);
    setBlockPriority(entry.priority || 'normal');
    setBlockNotes(entry.notes || '');
    setInlineNewTypeOpen(false);
    setBlockModalOpen(true);
  };

  const openEditTemplateModal = (tpl: WeeklyScheduleTemplate) => {
    setInspectedItem(null);
    setEditingEntry(null);
    setEditingTemplate(tpl);
    setBlockScope('template');
    lastAutoTitleRef.current = '';
    setBlockTitle(tpl.title);
    setBlockType(tpl.block_type);
    setBlockDays([tpl.day_of_week]);
    setBlockStartTime(tpl.start_time);
    setBlockEndTime(tpl.end_time);
    setBlockSubjectId(tpl.subject_id ? String(tpl.subject_id) : '');
    setBlockFrontId(tpl.front_id ? String(tpl.front_id) : '');
    setBlockColor(tpl.color || resolveBlockTypeMeta(tpl.block_type, customBlockTypes).defaultColor);
    setBlockPriority(tpl.priority || 'normal');
    setBlockNotes(tpl.notes || '');
    setInlineNewTypeOpen(false);
    setBlockModalOpen(true);
  };

  const canReplaceTitleAutomatically = () =>
    !editingEntry &&
    !editingTemplate &&
    (!blockTitle.trim() || blockTitle.trim() === lastAutoTitleRef.current);

  const handleSelectBlockType = (nextType: string) => {
    setBlockType(nextType);
    const meta = resolveBlockTypeMeta(nextType, customBlockTypes);

    if (nextType === 'front') {
      const candidates = blockSubjectId
        ? fronts.filter((f) => String(f.subject_id ?? '') === blockSubjectId)
        : fronts;
      const firstFront =
        (blockFrontId ? fronts.find((f) => String(f.id) === blockFrontId) : undefined) ||
        candidates[0];
      if (firstFront) {
        setBlockFrontId(String(firstFront.id));
        if (firstFront.subject_id) {
          setBlockSubjectId(String(firstFront.subject_id));
        }
        setBlockColor(firstFront.color || firstFront.subject_color || meta.defaultColor);
        if (canReplaceTitleAutomatically()) {
          const nextTitle = formatFrontBlockTitle(firstFront);
          lastAutoTitleRef.current = nextTitle;
          setBlockTitle(nextTitle);
        }
      } else if (!blockSubjectId) {
        setBlockColor(meta.defaultColor);
      }
      return;
    }

    setBlockFrontId('');
    if (!blockSubjectId) {
      setBlockColor(meta.defaultColor);
    }
    if (canReplaceTitleAutomatically()) {
      let autoTitle = '';
      if (nextType === 'exam') autoTitle = 'Simulado';
      else if (nextType === 'exam_correction') autoTitle = 'Correção do Simulado';
      else if (nextType === 'essay') autoTitle = 'Redação';
      else if (nextType === 'review') autoTitle = 'Revisão Ativa';
      else if (nextType === 'reading') autoTitle = 'Leitura';
      else if (nextType !== 'study') autoTitle = meta.label;
      if (autoTitle) {
        lastAutoTitleRef.current = autoTitle;
        setBlockTitle(autoTitle);
      }
    }
  };

  const handleSelectSubject = (nextIdStr: string) => {
    setBlockSubjectId(nextIdStr);
    const sub = subjects.find((s) => String(s.id) === nextIdStr);

    if (blockType === 'front') {
      const matchingFronts = nextIdStr
        ? fronts.filter((f) => String(f.subject_id ?? '') === nextIdStr)
        : fronts;
      const stillValid = matchingFronts.find((f) => String(f.id) === blockFrontId);
      const chosenFront = stillValid || matchingFronts[0] || null;
      if (chosenFront) {
        setBlockFrontId(String(chosenFront.id));
        setBlockColor(chosenFront.color || sub?.color || '#8B5CF6');
        if (canReplaceTitleAutomatically()) {
          const nextTitle = formatFrontBlockTitle(chosenFront);
          lastAutoTitleRef.current = nextTitle;
          setBlockTitle(nextTitle);
        }
      } else {
        setBlockFrontId('');
        if (sub) {
          setBlockColor(sub.color);
          if (canReplaceTitleAutomatically()) {
            lastAutoTitleRef.current = sub.name;
            setBlockTitle(sub.name);
          }
        }
      }
      return;
    }

    if (sub) {
      setBlockColor(sub.color);
      if (canReplaceTitleAutomatically()) {
        lastAutoTitleRef.current = sub.name;
        setBlockTitle(sub.name);
      }
    }
  };

  const handleSelectFront = (nextFrontIdStr: string) => {
    setBlockFrontId(nextFrontIdStr);
    const front = fronts.find((f) => String(f.id) === nextFrontIdStr);
    if (!front) return;
    if (front.subject_id) {
      setBlockSubjectId(String(front.subject_id));
    }
    setBlockColor(front.color || front.subject_color || '#8B5CF6');
    if (canReplaceTitleAutomatically()) {
      const nextTitle = formatFrontBlockTitle(front);
      lastAutoTitleRef.current = nextTitle;
      setBlockTitle(nextTitle);
    }
  };

  const applyDurationPreset = (mins: number) => {
    const startMin = parseTimeToMinutes(blockStartTime);
    const endMin = Math.min(23 * 60 + 55, startMin + mins);
    setBlockEndTime(minutesToTimeStr(endMin));
  };

  const toggleDaySelection = (day: number) => {
    if (editingEntry || editingTemplate) {
      setBlockDays([day]);
      return;
    }
    setBlockDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  // Persist time slots helper
  const saveTimeSlots = async (nextSlots: WeeklyTimeSlotRow[], successMsg?: string) => {
    try {
      const normalized = normalizeAndSortTimeSlots(nextSlots);
      await api.put('/weekly-schedule/time-slots', { timeSlots: normalized });
      if (successMsg) pushToast({ message: successMsg, tone: 'success' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao atualizar horários da tabela.', tone: 'error' });
    }
  };

  // Persist custom block types helper
  const saveCustomTypesList = async (nextList: WeeklyCustomBlockType[], successMsg?: string) => {
    try {
      await api.put('/weekly-schedule/custom-types', { customBlockTypes: nextList });
      if (successMsg) pushToast({ message: successMsg, tone: 'success' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao salvar tipos de bloco.', tone: 'error' });
    }
  };

  const handleCreateInlineCustomType = async () => {
    const label = inlineTypeName.trim();
    if (!label) {
      pushToast({ message: 'Digite o nome do novo tipo de bloco.', tone: 'warning' });
      return;
    }
    const newItem: WeeklyCustomBlockType = {
      key: slugifyCustomTypeKey(label),
      label,
      shortLabel: label.slice(0, 18),
      defaultColor: inlineTypeColor,
      description: 'Tipo personalizado',
    };
    await saveCustomTypesList([...customBlockTypes, newItem], `Tipo "${label}" criado!`);
    setBlockType(newItem.key);
    if (!blockSubjectId) setBlockColor(newItem.defaultColor);
    if (!blockTitle.trim()) setBlockTitle(newItem.label);
    setInlineNewTypeOpen(false);
    setInlineTypeName('');
  };

  const handleSaveCustomTypeFromManager = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newTypeName.trim();
    if (!label) {
      pushToast({ message: 'Informe o nome do tipo de bloco.', tone: 'warning' });
      return;
    }
    const shortLabel = (newTypeShort.trim() || label).slice(0, 20);
    if (editingCustomTypeKey) {
      const updated = customBlockTypes.map((c) =>
        c.key === editingCustomTypeKey
          ? {
              ...c,
              label,
              shortLabel,
              defaultColor: newTypeColor,
              description: newTypeDesc.trim() || 'Tipo personalizado',
            }
          : c
      );
      await saveCustomTypesList(updated, `Tipo "${label}" atualizado!`);
    } else {
      const newItem: WeeklyCustomBlockType = {
        key: slugifyCustomTypeKey(label),
        label,
        shortLabel,
        defaultColor: newTypeColor,
        description: newTypeDesc.trim() || 'Tipo personalizado',
      };
      await saveCustomTypesList([...customBlockTypes, newItem], `Tipo "${label}" adicionado!`);
    }
    setEditingCustomTypeKey(null);
    setNewTypeName('');
    setNewTypeShort('');
    setNewTypeDesc('');
    setNewTypeColor('#4F46E5');
  };

  const handleDeleteCustomType = async (key: string) => {
    const next = customBlockTypes.filter((c) => c.key !== key);
    await saveCustomTypesList(next, 'Tipo de bloco removido.');
  };

  const openAddSlotModal = (defaultStart?: string, defaultEnd?: string) => {
    setEditingSlotId(null);
    if (defaultStart && defaultEnd) {
      setSlotStart(defaultStart);
      setSlotEnd(defaultEnd);
    } else {
      const last = configuredTimeSlots[configuredTimeSlots.length - 1];
      const nextStartMin = last ? parseTimeToMinutes(last.end_time) : 8 * 60;
      const clampedStart = Math.min(22 * 60 + 30, nextStartMin);
      const clampedEnd = Math.min(23 * 60 + 55, clampedStart + 60);
      setSlotStart(minutesToTimeStr(clampedStart));
      setSlotEnd(minutesToTimeStr(clampedEnd));
    }
    setSlotModalOpen(true);
  };

  const openEditSlotModal = (slot: WeeklyTimeSlotRow) => {
    setEditingSlotId(slot.id);
    setSlotStart(slot.start_time);
    setSlotEnd(slot.end_time);
    setSlotModalOpen(true);
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parseTimeToMinutes(slotEnd) <= parseTimeToMinutes(slotStart)) {
      pushToast({ message: 'O término do horário precisa ser depois do início.', tone: 'warning' });
      return;
    }
    const newRow: WeeklyTimeSlotRow = {
      id: editingSlotId || `slot-${slotStart.replace(':', '')}-${slotEnd.replace(':', '')}`,
      start_time: slotStart,
      end_time: slotEnd,
    };
    const nextSlots = editingSlotId
      ? configuredTimeSlots.some((s) => s.id === editingSlotId)
        ? configuredTimeSlots.map((s) => (s.id === editingSlotId ? newRow : s))
        : [...configuredTimeSlots, newRow]
      : [...configuredTimeSlots, newRow];

    await saveTimeSlots(
      nextSlots,
      editingSlotId ? `Linha ${slotStart}–${slotEnd} atualizada.` : `Horário ${slotStart}–${slotEnd} adicionado à tabela!`
    );
    setSlotModalOpen(false);
  };

  const handleQuickAppendHourRow = async () => {
    const last = configuredTimeSlots[configuredTimeSlots.length - 1];
    const startMin = last ? parseTimeToMinutes(last.end_time) : 8 * 60;
    if (startMin >= 23 * 60 + 30) {
      openAddSlotModal('06:00', '07:00');
      return;
    }
    const endMin = Math.min(23 * 60 + 55, startMin + 60);
    const s = minutesToTimeStr(startMin);
    const e = minutesToTimeStr(endMin);
    await saveTimeSlots(
      [...configuredTimeSlots, { id: `slot-${s.replace(':', '')}-${e.replace(':', '')}`, start_time: s, end_time: e }],
      `Linha ${s}–${e} adicionada!`
    );
  };

  const handleRemoveSlotRow = async (slot: WeeklyTimeSlotRow) => {
    try {
      const res = await api.post<{
        ok: boolean;
        removedTemplates: number;
        removedEntries: number;
      }>('/weekly-schedule/remove-slot', {
        slotId: slot.id,
        start_time: slot.start_time,
        end_time: slot.end_time,
      });
      setSlotModalOpen(false);
      const removedTotal = (res.removedTemplates ?? 0) + (res.removedEntries ?? 0);
      pushToast({
        message:
          removedTotal > 0
            ? `Horário ${slot.start_time}–${slot.end_time} excluído de todas as tabelas (${removedTotal} bloco(s) removido(s)).`
            : `Linha ${slot.start_time}–${slot.end_time} removida de todas as tabelas.`,
        tone: 'info',
      });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao excluir esta faixa de horário.', tone: 'error' });
    }
  };

  const handleClearAllTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clearConfirmText.trim() !== 'APAGAR DADOS') {
      pushToast({
        message: 'Digite APAGAR DADOS exatamente em maiúsculo para confirmar.',
        tone: 'warning',
      });
      return;
    }
    setClearingTable(true);
    try {
      await api.post('/weekly-schedule/clear-all', { confirmText: 'APAGAR DADOS' });
      setClearTableModalOpen(false);
      setClearConfirmText('');
      setInspectedItem(null);
      setContextMenu(null);
      pushToast({
        message: 'Toda a tabela e os horários cadastrados foram apagados.',
        tone: 'info',
      });
      bumpData();
      await loadData();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Erro ao limpar a tabela.',
        tone: 'error',
      });
    } finally {
      setClearingTable(false);
    }
  };

  const toClipboardBlock = (item: WeeklyScheduleEntry | WeeklyScheduleTemplate) => ({
    title: item.title,
    block_type: item.block_type,
    subject_id: item.subject_id ?? null,
    front_id: item.front_id ?? null,
    syllabus_key: item.syllabus_key ?? null,
    color: item.subject_color || item.color || resolveBlockTypeMeta(item.block_type, customBlockTypes).defaultColor,
    priority: item.priority || 'normal',
    notes: item.notes || null,
  });

  const handleCopyCellBlock = (item: WeeklyScheduleEntry | WeeklyScheduleTemplate) => {
    const copied = toClipboardBlock(item);
    setCopiedCellBlock(copied);
    setContextMenu(null);
    pushToast({
      message: `"${copied.title}" copiado! Clique com o botão direito em qualquer célula para colar.`,
      tone: 'success',
    });
  };

  const handlePasteToCell = async (dayOfWeek: number, startTime: string, endTime: string) => {
    if (!copiedCellBlock) return;
    setContextMenu(null);
    try {
      await api.post('/weekly-schedule/batch-create', {
        mode: viewMode,
        week_start: payload?.weekStart || selectedWeekStart,
        cells: [{ day_of_week: dayOfWeek, start_time: startTime, end_time: endTime }],
        block: copiedCellBlock,
        skipDuplicates: false,
      });
      pushToast({
        message: `"${copiedCellBlock.title}" colado em ${WEEKLY_DAYS_META[dayOfWeek - 1]?.shortLabel ?? ''} ${startTime}–${endTime}.`,
        tone: 'success',
      });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Não foi possível colar neste horário.', tone: 'error' });
    }
  };

  const handleGenerateTableRange = async (e: React.FormEvent) => {
    e.preventDefault();
    const step = Number(genStep) || 60;
    const rows = generateTimeSlotsRange(genStart, genEnd, step);
    if (rows.length === 0) {
      pushToast({ message: 'Intervalo inválido para gerar linhas.', tone: 'warning' });
      return;
    }
    await saveTimeSlots(rows, `Grade gerada com ${rows.length} faixas (${genStart}–${genEnd}).`);
    setGeneratorModalOpen(false);
  };

  const handleSaveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = blockTitle.trim();
    if (!title) {
      pushToast({ message: 'Informe um título para encaixar na tabela.', tone: 'warning' });
      return;
    }
    if (parseTimeToMinutes(blockEndTime) <= parseTimeToMinutes(blockStartTime)) {
      pushToast({ message: 'O horário de término precisa ser depois do início.', tone: 'warning' });
      return;
    }
    setSavingBlock(true);
    try {
      const subIdNum = blockSubjectId ? Number(blockSubjectId) : null;
      const frontIdNum = blockType === 'front' && blockFrontId ? Number(blockFrontId) : null;
      if (editingTemplate) {
        await api.patch(`/weekly-schedule/templates/${editingTemplate.id}`, {
          title,
          block_type: blockType,
          day_of_week: blockDays[0] ?? 1,
          start_time: blockStartTime,
          end_time: blockEndTime,
          subject_id: subIdNum,
          front_id: frontIdNum,
          color: blockColor,
          priority: blockPriority,
          notes: blockNotes.trim() || null,
        });
        pushToast({ message: 'Célula da Semana Padrão atualizada!', tone: 'success' });
      } else if (editingEntry) {
        await api.patch(`/weekly-schedule/entries/${editingEntry.id}`, {
          title,
          block_type: blockType,
          day_of_week: blockDays[0] ?? editingEntry.day_of_week,
          start_time: blockStartTime,
          end_time: blockEndTime,
          subject_id: subIdNum,
          front_id: frontIdNum,
          color: blockColor,
          priority: blockPriority,
          notes: blockNotes.trim() || null,
          scope: blockScope,
        });
        pushToast({
          message:
            blockScope === 'template'
              ? 'Atualizado nesta semana e na Semana Padrão!'
              : 'Ajustado apenas nesta semana.',
          tone: 'success',
        });
      } else if (blockScope === 'template') {
        await api.post('/weekly-schedule/templates', {
          title,
          block_type: blockType,
          days_of_week: blockDays,
          start_time: blockStartTime,
          end_time: blockEndTime,
          subject_id: subIdNum,
          front_id: frontIdNum,
          color: blockColor,
          priority: blockPriority,
          notes: blockNotes.trim() || null,
          splitBySlots: true,
        });
        pushToast({
          message:
            blockDays.length > 1
              ? `${blockDays.length} horários encaixados na Semana Padrão!`
              : 'Horário encaixado na Semana Padrão!',
          tone: 'success',
        });
      } else {
        for (const day of blockDays) {
          await api.post('/weekly-schedule/entries', {
            week_start: payload?.weekStart || selectedWeekStart,
            day_of_week: day,
            start_time: blockStartTime,
            end_time: blockEndTime,
            title,
            block_type: blockType,
            subject_id: subIdNum,
            front_id: frontIdNum,
            color: blockColor,
            priority: blockPriority,
            notes: blockNotes.trim() || null,
            splitBySlots: true,
          });
        }
        pushToast({ message: 'Horário encaixado apenas nesta semana!', tone: 'success' });
      }
      setBlockModalOpen(false);
      bumpData();
      await loadData();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao salvar horário.', tone: 'error' });
    } finally {
      setSavingBlock(false);
    }
  };

  const handleDeleteEntry = async (entry: WeeklyScheduleEntry) => {
    try {
      await api.del(`/weekly-schedule/entries/${entry.id}`);
      setInspectedItem(null);
      pushToast({ message: `"${entry.title}" removido apenas nesta semana.`, tone: 'info' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Não foi possível remover este horário.', tone: 'error' });
    }
  };

  const handleDeleteTemplate = async (tpl: WeeklyScheduleTemplate) => {
    try {
      await api.del(`/weekly-schedule/templates/${tpl.id}`);
      setInspectedItem(null);
      pushToast({ message: `"${tpl.title}" removido da Semana Padrão.`, tone: 'info' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Não foi possível remover da Semana Padrão.', tone: 'error' });
    }
  };

  const openFeedbackModal = (entry: WeeklyScheduleEntry, initialStatus: WeeklyEntryStatus) => {
    setInspectedItem(null);
    setFeedbackEntry(entry);
    setFbStatus(initialStatus);
    setFbFocus(entry.feedback_focus ?? (initialStatus === 'missed' ? null : 4));
    setFbFatigue(entry.feedback_fatigue ?? 2);
    const dur = computeBlockDurationMinutes(entry.start_time, entry.end_time);
    setFbActualMin(
      entry.actual_minutes !== null && entry.actual_minutes !== undefined
        ? String(entry.actual_minutes)
        : initialStatus === 'done'
          ? String(dur)
          : initialStatus === 'partial'
            ? String(Math.round(dur / 2))
            : '0'
    );
    setFbNote(entry.feedback_note || '');

    const suggested = payload
      ? findNextAvailableSlotInWeek({
          missedEntry: entry,
          weekEntries: payload.entries,
          weekStart: payload.weekStart,
        })
      : null;

    if (suggested) {
      setFbRescheduleMode('auto');
      setFbManualDay(suggested.targetDayOfWeek);
      setFbManualStart(suggested.startTime);
      setFbManualEnd(suggested.endTime);
    } else {
      setFbRescheduleMode(entry.day_of_week === 7 ? 'none' : 'manual');
      const fallbackDay = entry.day_of_week < 7 ? entry.day_of_week + 1 : 7;
      setFbManualDay(fallbackDay);
      setFbManualStart(entry.start_time);
      setFbManualEnd(entry.end_time);
    }
  };

  const handleQuickToggleMissed = async (entry: WeeklyScheduleEntry) => {
    const isCurrentlyMissed = entry.status === 'missed';
    try {
      const res = await api.post<{
        entry: WeeklyScheduleEntry;
        rescheduledEntry: WeeklyScheduleEntry | null;
        rescheduleInfo: {
          targetDayOfWeek: number;
          targetDate: string;
          startTime: string;
          endTime: string;
          note: string;
        } | null;
      }>(`/weekly-schedule/entries/${entry.id}/feedback`, isCurrentlyMissed
        ? {
            status: 'pending',
            actual_minutes: null,
          }
        : {
            status: 'missed',
            auto_reschedule: true,
            actual_minutes: 0,
          });
      setInspectedItem(null);
      if (isCurrentlyMissed) {
        pushToast({ message: `"${entry.title}" restaurado como feito!`, tone: 'success' });
      } else if (res.rescheduleInfo) {
        const dayMeta = WEEKLY_DAYS_META[res.rescheduleInfo.targetDayOfWeek - 1];
        pushToast({
          message: `"${entry.title}" marcado como não feito e movido para ${dayMeta?.label ?? res.rescheduleInfo.targetDate} (${res.rescheduleInfo.startTime}–${res.rescheduleInfo.endTime}) nesta semana.`,
          tone: 'info',
          durationMs: 6000,
        });
      } else {
        pushToast({ message: `"${entry.title}" marcado como não feito nesta semana.`, tone: 'info' });
      }
      bumpData();
      await loadData();
    } catch (err) {
      pushToast({
        message: err instanceof Error && err.message ? err.message : 'Erro ao atualizar status.',
        tone: 'error',
      });
    }
  };

  const autoSuggestion = useMemo(() => {
    if (!feedbackEntry || !payload) return null;
    return findNextAvailableSlotInWeek({
      missedEntry: feedbackEntry,
      weekEntries: payload.entries,
      weekStart: payload.weekStart,
    });
  }, [feedbackEntry, payload]);

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackEntry) return;
    if (
      fbStatus === 'missed' &&
      fbRescheduleMode === 'manual' &&
      parseTimeToMinutes(fbManualEnd) <= parseTimeToMinutes(fbManualStart)
    ) {
      pushToast({ message: 'Horário de término do reagendamento precisa ser maior que o início.', tone: 'warning' });
      return;
    }

    setSavingFeedback(true);
    try {
      const parsedMin = fbActualMin.trim() === '' ? null : Math.max(0, Math.round(Number(fbActualMin)));
      const res = await api.post<{
        entry: WeeklyScheduleEntry;
        rescheduledEntry: WeeklyScheduleEntry | null;
        rescheduleInfo: {
          targetDayOfWeek: number;
          targetDate: string;
          startTime: string;
          endTime: string;
          note: string;
        } | null;
      }>(`/weekly-schedule/entries/${feedbackEntry.id}/feedback`, {
        status: fbStatus,
        feedback_focus: fbStatus === 'missed' ? null : fbFocus,
        feedback_fatigue: fbFatigue,
        feedback_note: fbNote.trim() || null,
        actual_minutes: Number.isFinite(parsedMin as number) ? parsedMin : null,
        auto_reschedule: fbStatus === 'missed' ? fbRescheduleMode !== 'none' : false,
        ...(fbStatus === 'missed' && fbRescheduleMode === 'manual'
          ? {
              manual_target_day: fbManualDay,
              manual_start_time: fbManualStart,
              manual_end_time: fbManualEnd,
            }
          : {}),
      });

      if (res.rescheduleInfo) {
        const dayMeta = WEEKLY_DAYS_META[res.rescheduleInfo.targetDayOfWeek - 1];
        pushToast({
          message: `"${feedbackEntry.title}" jogado para ${dayMeta?.label ?? res.rescheduleInfo.targetDate} (${res.rescheduleInfo.startTime}–${res.rescheduleInfo.endTime}) apenas nesta semana!`,
          tone: 'success',
          durationMs: 6500,
        });
      } else if (fbStatus === 'missed') {
        pushToast({
          message: 'Marcado como não estudado nesta semana.',
          tone: 'info',
        });
      } else {
        pushToast({ message: 'Feedback registrado no cronograma!', tone: 'success' });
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

  const handleResetWeekToStandard = async () => {
    if (!payload) return;
    try {
      await api.post('/weekly-schedule/reset-week', { weekStart: payload.weekStart });
      setConfirmResetOpen(false);
      pushToast({ message: 'Semana restaurada exatamente para a Semana Padrão!', tone: 'success' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao restaurar semana padrão.', tone: 'error' });
    }
  };

  const activeSummary = useMemo(() => {
    if (!payload) return null;
    return viewMode === 'template' ? payload.templateSummary : payload.summary;
  }, [payload, viewMode]);

  const activeItems = useMemo<Array<WeeklyScheduleEntry | WeeklyScheduleTemplate>>(() => {
    if (!payload) return [];
    return viewMode === 'template'
      ? payload.templates.filter((t) => Number(t.active) === 1 && !t.deleted_at)
      : payload.entries.filter((e) => !e.deleted_at);
  }, [payload, viewMode]);

  const tableRows = useMemo(
    () => buildScheduleTableGrid(configuredTimeSlots, activeItems),
    [configuredTimeSlots, activeItems]
  );

  // Close context menu cleanly on outside click, Escape, or scroll
  useEffect(() => {
    if (!contextMenu) return;
    const handleClose = () => setContextMenu(null);
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKey);
    };
  }, [contextMenu]);

  // Excel-style click-hold drag-fill lifecycle
  const tableRowsRef = useRef(tableRows);
  tableRowsRef.current = tableRows;
  const dragFillStateRef = useRef(dragFillState);
  dragFillStateRef.current = dragFillState;

  useEffect(() => {
    const handleMouseMove = (ev: MouseEvent) => {
      const pending = pendingDragRef.current;
      if (!pending || dragFillStateRef.current) return;
      const dx = Math.abs(ev.clientX - pending.startX);
      const dy = Math.abs(ev.clientY - pending.startY);
      if (dx > 8 || dy > 8) {
        suppressNextClickRef.current = true;
        setDragFillState({
          originRowIdx: pending.originRowIdx,
          originDay: pending.originDay,
          currentRowIdx: pending.originRowIdx,
          currentDay: pending.originDay,
          sourceItem: pending.item,
        });
      }
    };

    const handleMouseUp = async () => {
      pendingDragRef.current = null;
      const activeDrag = dragFillStateRef.current;
      if (!activeDrag) return;
      setDragFillState(null);

      const minRow = Math.min(activeDrag.originRowIdx, activeDrag.currentRowIdx);
      const maxRow = Math.max(activeDrag.originRowIdx, activeDrag.currentRowIdx);
      const minDay = Math.min(activeDrag.originDay, activeDrag.currentDay);
      const maxDay = Math.max(activeDrag.originDay, activeDrag.currentDay);

      const rowsSnap = tableRowsRef.current;
      const targetCells: Array<{ day_of_week: number; start_time: string; end_time: string }> = [];
      for (let rIdx = minRow; rIdx <= maxRow; rIdx += 1) {
        const slotRow = rowsSnap[rIdx]?.slot;
        if (!slotRow) continue;
        for (let day = minDay; day <= maxDay; day += 1) {
          if (rIdx === activeDrag.originRowIdx && day === activeDrag.originDay) continue;
          targetCells.push({
            day_of_week: day,
            start_time: slotRow.start_time,
            end_time: slotRow.end_time,
          });
        }
      }

      if (targetCells.length === 0) return;

      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 150);

      const item = activeDrag.sourceItem;
      const typeMeta = resolveBlockTypeMeta(item.block_type, customBlockTypes);
      try {
        const res = await api.post<{ ok: boolean; createdCount: number }>('/weekly-schedule/batch-create', {
          mode: viewMode,
          week_start: payload?.weekStart || selectedWeekStart,
          cells: targetCells,
          block: {
            title: item.title,
            block_type: item.block_type,
            subject_id: item.subject_id ?? null,
            front_id: item.front_id ?? null,
            syllabus_key: item.syllabus_key ?? null,
            color: item.subject_color || item.color || typeMeta.defaultColor,
            priority: item.priority || 'normal',
            notes: item.notes || null,
          },
          skipDuplicates: true,
        });
        if (res.createdCount > 0) {
          pushToast({
            message: `${res.createdCount} célula(s) preenchida(s) com "${item.title}"!`,
            tone: 'success',
          });
          bumpData();
          await loadData();
        }
      } catch {
        pushToast({ message: 'Erro ao preencher células arrastadas.', tone: 'error' });
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [bumpData, customBlockTypes, loadData, payload?.weekStart, pushToast, selectedWeekStart, viewMode]);

  const isCellInDragSelection = (rowIdx: number, dayOfWeek: number): boolean => {
    if (!dragFillState) return false;
    const minRow = Math.min(dragFillState.originRowIdx, dragFillState.currentRowIdx);
    const maxRow = Math.max(dragFillState.originRowIdx, dragFillState.currentRowIdx);
    const minDay = Math.min(dragFillState.originDay, dragFillState.currentDay);
    const maxDay = Math.max(dragFillState.originDay, dragFillState.currentDay);
    return rowIdx >= minRow && rowIdx <= maxRow && dayOfWeek >= minDay && dayOfWeek <= maxDay;
  };

  const entriesById = useMemo(() => {
    const map = new Map<number, WeeklyScheduleEntry>();
    for (const e of payload?.entries ?? []) map.set(e.id, e);
    return map;
  }, [payload]);

  const hasTemporaryWeekChanges = useMemo(() => {
    if (!payload) return false;
    return payload.entries.some(
      (e) =>
        e.rescheduled_from_id !== null ||
        e.template_id === null ||
        e.status !== 'pending' ||
        e.feedback_note !== null
    );
  }, [payload]);

  const studentName = typeof settings.studentName === 'string' ? settings.studentName.trim() : '';
  const maxDayPlannedMinutes = useMemo(() => {
    if (!activeSummary) return 1;
    return Math.max(60, ...activeSummary.days.map((d) => d.plannedMinutes));
  }, [activeSummary]);

  const examAndCorrectionSummary = useMemo(() => {
    if (!activeSummary) return { count: 0, minutes: 0 };
    const relevant = activeSummary.byBlockType.filter(
      (b) => b.key === 'exam' || b.key === 'exam_correction' || b.key === 'essay'
    );
    return {
      count: relevant.reduce((s, x) => s + x.blocksCount, 0),
      minutes: relevant.reduce((s, x) => s + x.plannedMinutes, 0),
    };
  }, [activeSummary]);

  const subjectOptions = useMemo(
    () => [
      { value: '', label: 'Sem matéria específica' },
      ...subjects.map((s) => ({
        value: String(s.id),
        label: s.name,
        dotColor: s.color,
        sublabel: s.area,
      })),
    ],
    [subjects]
  );

  const blockTypeOptions = useMemo(
    () =>
      allBlockTypeOptions.map((opt) => ({
        value: opt.key,
        label: opt.label,
        dotColor: opt.defaultColor,
        sublabel: opt.isCustom ? 'Personalizado' : undefined,
      })),
    [allBlockTypeOptions]
  );

  const filteredModalFronts = useMemo(() => {
    if (!blockSubjectId) return fronts;
    return fronts.filter((f) => String(f.subject_id ?? '') === blockSubjectId);
  }, [fronts, blockSubjectId]);

  const frontSelectOptions = useMemo(
    () => [
      {
        value: '',
        label:
          filteredModalFronts.length > 0
            ? 'Selecionar frente...'
            : 'Nenhuma frente nesta matéria',
      },
      ...filteredModalFronts.map((f) => ({
        value: String(f.id),
        label: blockSubjectId
          ? `${f.code} — ${f.name}`
          : `${f.subject_name ? `${f.subject_name} · ` : ''}${f.code} — ${f.name}`,
        dotColor: f.color || f.subject_color || '#8B5CF6',
        sublabel: `${f.topics_count} tópico(s) · ${f.progress_pct}%`,
      })),
    ],
    [filteredModalFronts, blockSubjectId]
  );

  const selectedModalFront = useMemo(
    () => fronts.find((f) => String(f.id) === blockFrontId) ?? null,
    [fronts, blockFrontId]
  );

  const priorityOptions = useMemo(
    () =>
      (Object.keys(WEEKLY_PRIORITY_META) as WeeklyBlockPriority[]).map((key) => ({
        value: key,
        label: WEEKLY_PRIORITY_META[key],
      })),
    []
  );

  const daySelectOptions = useMemo(
    () =>
      WEEKLY_DAYS_META.map((d) => ({
        value: String(d.dayOfWeek),
        label: payload
          ? `${d.label} (${formatDateShortBR(addDaysISO(payload.weekStart, d.dayOfWeek - 1))})`
          : d.label,
      })),
    [payload]
  );

  const inspectedEntry = viewMode === 'week' ? (inspectedItem as WeeklyScheduleEntry | null) : null;
  const inspectedTemplate = viewMode === 'template' ? (inspectedItem as WeeklyScheduleTemplate | null) : null;

  return (
    <div className="space-y-6">
      {/* ==================== SCREEN HEADER (HIDDEN IN PRINT) ==================== */}
      <div className="no-print space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <CalendarRange className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight">
                Cronograma Semanal
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                Monte sua grade em formato de tabela, crie tipos de bloco e encaixe horários com total autonomia.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedPills
              groupId="cronograma-top-mode"
              value={scheduleMode}
              onChange={(v) => handleScheduleModeChange(v)}
              options={[
                { value: 'horario', label: 'Por Horário' },
                { value: 'tempo', label: 'Por Tempo' },
              ]}
              className="bg-[var(--surface-2)]/80 p-1 rounded-full"
            />
            {scheduleMode === 'horario' && (
              <>
                <button
                  type="button"
                  onClick={() => openAddSlotModal()}
                  className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap shrink-0 shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>Adicionar horário</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTypesModalOpen(true)}
                  className="px-3.5 py-2 rounded-full liquid-glass text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
                >
                  <Tag className="w-4 h-4 text-[var(--accent)]" />
                  <span>Tipos de bloco</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratorModalOpen(true)}
                  className="px-3.5 py-2 rounded-full liquid-glass text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
                >
                  <Wand2 className="w-4 h-4 text-[var(--accent)]" />
                  <span>Gerar horários</span>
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
                    setClearTableModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-full liquid-glass border border-[var(--semantic-error)]/30 text-[var(--semantic-error)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--semantic-error)]/10 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Limpar tabela</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mode & Week Navigation Bar (Por Horário) */}
        {scheduleMode === 'horario' && (
          <div className="rounded-[20px] liquid-glass p-3 sm:px-4 flex flex-wrap items-center justify-between gap-3">
            <SegmentedPills
              groupId="weekly-schedule-mode"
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

                {hasTemporaryWeekChanges && (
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
                  Esta grade fixa se repete automaticamente toda semana. Alterações pontuais ficam só na semana atual.
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {scheduleMode === 'tempo' ? (
        <WeeklyTempoBoard subjects={subjects} fronts={fronts} />
      ) : (
        <>

      {/* ==================== MINIMALIST WORD/EXCEL-STYLE TIMETABLE (SCREEN) ==================== */}
      <div className="no-print space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--text-tertiary)]">
          <span>
            Clique em uma célula vazia para encaixar · Botão direito copia/cola · Arraste segurando para preencher como no Excel.
          </span>
          {activeSummary && (
            <span className="font-mono-tabular text-[var(--text-secondary)] font-medium">
              {tableRows.length} faixas · {formatDurationHM(activeSummary.totalPlannedMinutes)} na semana
            </span>
          )}
        </div>

        <div
          className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)]/80 backdrop-blur-md overflow-x-auto shadow-sm ${
            dragFillState ? 'select-none' : ''
          }`}
        >
          {loading && !payload ? (
            <div className="p-12 text-center text-sm text-[var(--text-secondary)]">
              Carregando grade semanal...
            </div>
          ) : (
            <table className="w-full border-collapse table-fixed min-w-[940px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-2)]/60">
                  <th className="w-[126px] px-3 py-3 text-left border-r border-[var(--border-hairline)] align-middle">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Horário
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)] font-normal mt-0.5">
                      Clique p/ editar
                    </div>
                  </th>
                  {WEEKLY_DAYS_META.map((dayMeta) => {
                    const daySummary = activeSummary?.days[dayMeta.dayOfWeek - 1];
                    const dayDateIso = payload ? addDaysISO(payload.weekStart, dayMeta.dayOfWeek - 1) : '';
                    const isToday = viewMode === 'week' && payload && dayDateIso === payload.todayIso;
                    const isHeaviest =
                      Boolean(activeSummary?.heaviestDay) &&
                      activeSummary?.heaviestDay?.dayOfWeek === dayMeta.dayOfWeek &&
                      (daySummary?.plannedMinutes ?? 0) > 0;

                    return (
                      <th
                        key={`th-${dayMeta.dayOfWeek}`}
                        className={`px-2.5 py-2.5 text-left border-r last:border-r-0 border-[var(--border-hairline)] align-top ${
                          isToday ? 'bg-[var(--accent-soft)]/55' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-xs sm:text-[13px] font-display font-bold truncate ${isToday ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
                            {dayMeta.label.replace('-feira', '')}
                          </span>
                          {isToday && (
                            <span className="text-[10px] font-semibold text-[var(--accent)] shrink-0">
                              Hoje
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-1 mt-0.5 text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                          <span>{viewMode === 'week' && dayDateIso ? formatDateShortBR(dayDateIso) : dayMeta.shortLabel}</span>
                          <span className={isHeaviest ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-secondary)]'}>
                            {daySummary && daySummary.plannedMinutes > 0
                              ? formatDurationHM(daySummary.plannedMinutes)
                              : '—'}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {tableRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 px-6 text-center space-y-3">
                      <p className="text-sm text-[var(--text-secondary)]">
                        Nenhuma faixa de horário na tabela ainda.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => openAddSlotModal('08:00', '09:00')}
                          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" /> Adicionar 08:00 – 09:00
                        </button>
                        <button
                          type="button"
                          onClick={() => setGeneratorModalOpen(true)}
                          className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Wand2 className="w-3.5 h-3.5" /> Gerar faixas do dia
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  tableRows.map((row, rowIdx) => {
                    const rowDur = computeBlockDurationMinutes(row.slot.start_time, row.slot.end_time);
                    return (
                      <tr
                        key={row.slot.id}
                        className="border-b border-[var(--border-hairline)] last:border-b-0"
                      >
                        {/* Horário Column */}
                        <td className="border-r border-[var(--border-hairline)] bg-[var(--surface-2)]/30 p-0 align-middle">
                          <div className="flex items-stretch justify-between min-h-[64px] group">
                            <button
                              type="button"
                              onClick={() => openEditSlotModal(row.slot)}
                              title="Editar esta faixa de horário"
                              className="flex-1 min-w-0 px-2.5 py-2 text-left hover:bg-[var(--surface-2)]/80 transition-colors flex flex-col justify-center"
                            >
                              <div className="text-[11.5px] font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap group-hover:text-[var(--accent)] transition-colors">
                                {row.slot.start_time} – {row.slot.end_time}
                              </div>
                              <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
                                <span>{formatDurationHM(rowDur)}</span>
                                {!row.isConfiguredRow && (
                                  <span className="text-[9.5px] font-sans text-[var(--accent)]">Extra</span>
                                )}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRemoveSlotRow(row.slot);
                              }}
                              title={`Excluir ${row.slot.start_time}–${row.slot.end_time} de todas as tabelas`}
                              aria-label={`Excluir horário ${row.slot.start_time} às ${row.slot.end_time}`}
                              className="px-2 flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 transition-colors shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>

                        {/* 7 Day Cells */}
                        {WEEKLY_DAYS_META.map((dayMeta) => {
                          const cell = row.cells[dayMeta.dayOfWeek];
                          if (!cell || cell.kind === 'spanned') {
                            return null;
                          }

                          const dayDateIso = payload ? addDaysISO(payload.weekStart, dayMeta.dayOfWeek - 1) : '';
                          const isToday = viewMode === 'week' && payload && dayDateIso === payload.todayIso;
                          const inDragSelection = isCellInDragSelection(rowIdx, dayMeta.dayOfWeek);

                          const handleCellMouseEnter = () => {
                            if (pendingDragRef.current && !dragFillStateRef.current) {
                              const pending = pendingDragRef.current;
                              if (pending.originRowIdx !== rowIdx || pending.originDay !== dayMeta.dayOfWeek) {
                                suppressNextClickRef.current = true;
                                setDragFillState({
                                  originRowIdx: pending.originRowIdx,
                                  originDay: pending.originDay,
                                  currentRowIdx: rowIdx,
                                  currentDay: dayMeta.dayOfWeek,
                                  sourceItem: pending.item,
                                });
                                return;
                              }
                            }
                            if (dragFillStateRef.current) {
                              setDragFillState((prev) =>
                                prev ? { ...prev, currentRowIdx: rowIdx, currentDay: dayMeta.dayOfWeek } : null
                              );
                            }
                          };

                          if (cell.kind === 'empty' || cell.items.length === 0) {
                            return (
                              <td
                                key={`cell-${row.slot.id}-${dayMeta.dayOfWeek}`}
                                onMouseEnter={handleCellMouseEnter}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    dayOfWeek: dayMeta.dayOfWeek,
                                    startTime: row.slot.start_time,
                                    endTime: row.slot.end_time,
                                    item: null,
                                  });
                                }}
                                className={`border-r last:border-r-0 border-[var(--border-hairline)] p-0 align-middle transition-colors ${
                                  inDragSelection
                                    ? 'bg-[var(--accent-soft)]/45 ring-2 ring-inset ring-[var(--accent)]'
                                    : isToday
                                      ? 'bg-[var(--accent-soft)]/18'
                                      : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  aria-label={`Encaixar em ${dayMeta.label} ${row.slot.start_time} às ${row.slot.end_time}`}
                                  onClick={() => {
                                    if (suppressNextClickRef.current) return;
                                    openCreateModal(dayMeta.dayOfWeek, {
                                      startTime: row.slot.start_time,
                                      endTime: row.slot.end_time,
                                    });
                                  }}
                                  className="w-full h-full min-h-[64px] px-2 py-2 flex items-center justify-center text-[11px] text-transparent hover:text-[var(--accent)] hover:bg-[var(--accent-soft)]/35 transition-all group cursor-pointer"
                                >
                                  <span className="inline-flex items-center gap-1 font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Plus className="w-3.5 h-3.5" />
                                    Encaixar
                                  </span>
                                </button>
                              </td>
                            );
                          }

                          // Cell with 1 or more items
                          return (
                            <td
                              key={`cell-${row.slot.id}-${dayMeta.dayOfWeek}`}
                              rowSpan={cell.rowSpan}
                              onMouseEnter={handleCellMouseEnter}
                              className={`border-r last:border-r-0 border-[var(--border-hairline)] p-1 align-top transition-colors ${
                                inDragSelection
                                  ? 'bg-[var(--accent-soft)]/45 ring-2 ring-inset ring-[var(--accent)]'
                                  : isToday
                                    ? 'bg-[var(--accent-soft)]/18'
                                    : ''
                              }`}
                            >
                              <div className="flex flex-col gap-1 h-full">
                                {cell.items.map((item) => {
                                  const entry = viewMode === 'week' ? (item as WeeklyScheduleEntry) : null;
                                  const tpl = viewMode === 'template' ? (item as WeeklyScheduleTemplate) : null;
                                  const typeMeta = resolveBlockTypeMeta(item.block_type, customBlockTypes);
                                  const accentHex = item.subject_color || item.color || typeMeta.defaultColor;
                                  const status = entry?.status ?? 'pending';
                                  const targetEntry = entry?.rescheduled_to_entry_id
                                    ? entriesById.get(entry.rescheduled_to_entry_id)
                                    : null;
                                  const origDayMeta = entry?.rescheduled_from_day
                                    ? WEEKLY_DAYS_META[entry.rescheduled_from_day - 1]
                                    : null;

                                  return (
                                    <div
                                      key={`${viewMode}-${row.slot.id}-${item.id}`}
                                      onMouseDown={(e) => {
                                        if (e.button !== 0) return;
                                        pendingDragRef.current = {
                                          originRowIdx: rowIdx,
                                          originDay: dayMeta.dayOfWeek,
                                          startX: e.clientX,
                                          startY: e.clientY,
                                          item,
                                        };
                                      }}
                                      onClick={() => {
                                        if (suppressNextClickRef.current) {
                                          suppressNextClickRef.current = false;
                                          return;
                                        }
                                        setInspectedItem(item);
                                      }}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setContextMenu({
                                          x: e.clientX,
                                          y: e.clientY,
                                          dayOfWeek: dayMeta.dayOfWeek,
                                          startTime: row.slot.start_time,
                                          endTime: row.slot.end_time,
                                          item,
                                        });
                                      }}
                                      role="button"
                                      tabIndex={0}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          setInspectedItem(item);
                                        }
                                      }}
                                      style={{
                                        backgroundColor: hexToRgba(accentHex, status === 'missed' ? 0.05 : 0.13),
                                        borderColor: hexToRgba(accentHex, status === 'missed' ? 0.18 : 0.36),
                                      }}
                                      className={`group/cell relative w-full flex-1 min-h-[56px] rounded-xl border px-2.5 py-2 text-left cursor-pointer transition-all hover:brightness-105 flex flex-col justify-between gap-1 ${
                                        status === 'missed' ? 'opacity-65' : ''
                                      }`}
                                    >
                                      <div className="space-y-0.5 pr-4">
                                        <div className="flex items-start gap-1.5">
                                          <span
                                            className="w-2 h-2 rounded-full shrink-0 mt-1.5"
                                            style={{ backgroundColor: accentHex }}
                                          />
                                          <span
                                            className={`text-xs font-semibold leading-snug break-words ${
                                              status === 'missed'
                                                ? 'line-through text-[var(--text-secondary)]'
                                                : 'text-[var(--text-primary)]'
                                            }`}
                                          >
                                            {item.title}
                                          </span>
                                        </div>

                                        <div className="text-[10.5px] text-[var(--text-secondary)] pl-3.5 leading-tight truncate">
                                          <span>
                                            {item.front_code
                                              ? `${typeMeta.shortLabel} · ${item.front_code}`
                                              : typeMeta.shortLabel}
                                          </span>
                                        </div>
                                      </div>

                                      {/* Quiet status / reschedule line */}
                                      {(status === 'missed' || status === 'partial' || origDayMeta || targetEntry) && (
                                        <div className="pl-3.5 text-[10px] font-medium leading-tight space-y-0.5">
                                          {status === 'partial' && (
                                            <div className="text-[var(--semantic-warning)]">
                                              ◔ Parcial
                                            </div>
                                          )}
                                          {status === 'missed' && (
                                            <div className="text-[var(--semantic-error)]">
                                              ✕ Não fiz
                                            </div>
                                          )}
                                          {origDayMeta && (
                                            <div className="text-[var(--accent)]">
                                              De {origDayMeta.shortLabel} (só esta semana)
                                            </div>
                                          )}
                                          {status === 'missed' && targetEntry && (
                                            <div className="text-[var(--semantic-info)]">
                                              → {WEEKLY_DAYS_META[targetEntry.day_of_week - 1]?.shortLabel} {targetEntry.start_time}
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {/* Quick Hover Actions (Stop propagation so click opens inspector cleanly) */}
                                      <div
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onClick={(e) => e.stopPropagation()}
                                        className="absolute top-1.5 right-1.5 flex opacity-0 group-hover/cell:opacity-100 focus-within:opacity-100 transition-opacity items-center gap-0.5 rounded-lg bg-[var(--surface-1)]/92 border border-[var(--border-hairline)] p-0.5 shadow-sm"
                                      >
                                        {entry && (
                                          <button
                                            type="button"
                                            title={status === 'missed' ? 'Desfazer: eu fiz sim' : 'Não fiz (marcar ✕ e remanejar)'}
                                            aria-label={status === 'missed' ? 'Desfazer não fiz' : 'Marcar que não fiz'}
                                            onClick={() => handleQuickToggleMissed(entry)}
                                            className={`p-1 rounded-md transition-colors ${
                                              status === 'missed'
                                                ? 'text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                                                : 'text-[var(--semantic-error)]/80 hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/15'
                                            }`}
                                          >
                                            {status === 'missed' ? (
                                              <RotateCcw className="w-3 h-3" />
                                            ) : (
                                              <X className="w-3 h-3" />
                                            )}
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          title="Copiar célula"
                                          aria-label="Copiar célula"
                                          onClick={() => handleCopyCellBlock(item)}
                                          className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--surface-2)]"
                                        >
                                          <Copy className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Editar"
                                          aria-label="Editar célula"
                                          onClick={() => (entry ? openEditEntryModal(entry) : tpl && openEditTemplateModal(tpl))}
                                          className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--surface-2)]"
                                        >
                                          <Edit3 className="w-3 h-3" />
                                        </button>
                                      </div>

                                      {/* Bottom-right Excel Fill Handle */}
                                      <button
                                        type="button"
                                        aria-label="Arrastar para preencher outras células"
                                        title="Arraste para preencher outras células"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          suppressNextClickRef.current = true;
                                          setDragFillState({
                                            originRowIdx: rowIdx,
                                            originDay: dayMeta.dayOfWeek,
                                            currentRowIdx: rowIdx,
                                            currentDay: dayMeta.dayOfWeek,
                                            sourceItem: item,
                                          });
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-[2px] bg-[var(--accent)] opacity-0 group-hover/cell:opacity-90 transition-opacity cursor-crosshair shadow-sm"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>

              {/* Table Bottom Row: Fast Row Addition (Word/Excel feel) */}
              {tableRows.length > 0 && (
                <tfoot>
                  <tr className="border-t border-[var(--border-hairline)] bg-[var(--surface-2)]/35">
                    <td colSpan={8} className="px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleQuickAppendHourRow}
                            className="px-3 py-1.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-hairline)] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                            <span>+1 hora após última linha</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openAddSlotModal()}
                            className="px-3 py-1.5 rounded-xl bg-transparent hover:bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-medium inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>Adicionar horário personalizado</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => openCreateModal(1)}
                          className="px-3 py-1.5 rounded-xl text-[var(--accent)] hover:bg-[var(--accent-soft)] font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <TableProperties className="w-3.5 h-3.5" />
                          <span>Encaixar vários dias de uma vez</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </div>
      </div>

      {/* ==================== BOTTOM WEEKLY SUMMARIES (SCREEN) ==================== */}
      {activeSummary && activeSummary.totalBlocks + activeSummary.missedBlocks > 0 && (
        <div className="no-print space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[20px] liquid-glass p-4 space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Carga semanal planejada
              </span>
              <div className="text-2xl font-display font-bold font-mono-tabular">
                {formatDurationHM(activeSummary.totalPlannedMinutes)}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                {activeSummary.totalBlocks} blocos ativos
                {viewMode === 'week' && activeSummary.totalCompletedMinutes > 0
                  ? ` · ${formatDurationHM(activeSummary.totalCompletedMinutes)} cumpridas`
                  : ''}
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Dia mais pesado da semana
              </span>
              <div className="text-2xl font-display font-bold truncate">
                {activeSummary.heaviestDay ? activeSummary.heaviestDay.label.replace('-feira', '') : '—'}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                {activeSummary.heaviestDay
                  ? `${formatDurationHM(activeSummary.heaviestDay.plannedMinutes)} (${activeSummary.heaviestDay.blocksCount} blocos)`
                  : 'Sem blocos definidos'}
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {viewMode === 'week' ? 'Aderência e média diária' : 'Média diária da semana'}
              </span>
              <div className="text-2xl font-display font-bold font-mono-tabular">
                {viewMode === 'week' && activeSummary.adherencePct !== null
                  ? `${activeSummary.adherencePct}%`
                  : formatDurationHM(activeSummary.avgDailyMinutes)}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                {viewMode === 'week'
                  ? `Média ${formatDurationHM(activeSummary.avgDailyMinutes)}/dia · ${activeSummary.rescheduledBlocks} remanejado(s)`
                  : `Total de ${formatDurationHM(activeSummary.totalPlannedMinutes)} distribuídos em 7 dias`}
              </div>
            </div>

            <div className="rounded-[20px] liquid-glass p-4 space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Simulados, correções e redação
              </span>
              <div className="text-2xl font-display font-bold font-mono-tabular">
                {formatDurationHM(examAndCorrectionSummary.minutes)}
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                {examAndCorrectionSummary.count} blocos práticos programados
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-display font-bold">Carga por dia da semana</h3>
                <button
                  type="button"
                  onClick={() => navigate('/rendimento')}
                  className="text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Ver em Rendimento</span>
                </button>
              </div>
              <div className="space-y-2.5">
                {activeSummary.days.map((d) => {
                  const pct = Math.min(100, Math.round((d.plannedMinutes / maxDayPlannedMinutes) * 100));
                  const donePct =
                    d.plannedMinutes > 0
                      ? Math.min(pct, Math.round((d.completedMinutes / maxDayPlannedMinutes) * 100))
                      : 0;
                  const isHeavy = activeSummary.heaviestDay?.dayOfWeek === d.dayOfWeek && d.plannedMinutes > 0;
                  return (
                    <div key={d.dayOfWeek} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className={isHeavy ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-secondary)]'}>
                          {d.label.replace('-feira', '')}
                          {isHeavy ? ' · Pico' : ''}
                        </span>
                        <span className="font-mono-tabular font-medium">
                          {d.plannedMinutes > 0 ? formatDurationHM(d.plannedMinutes) : '—'}
                          {d.missedCount > 0 ? ` (${d.missedCount} faltou)` : ''}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden relative">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]/35 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                        {viewMode === 'week' && donePct > 0 && (
                          <div
                            className="h-full rounded-full bg-[var(--accent)] absolute inset-y-0 left-0 transition-all"
                            style={{ width: `${donePct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-display font-bold">Resumo por tipo de atividade</h3>
              {activeSummary.byBlockType.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)]">Nenhum bloco ativo nesta visão.</p>
              ) : (
                <div className="space-y-2.5">
                  {activeSummary.byBlockType.map((item) => {
                    const share =
                      activeSummary.totalPlannedMinutes > 0
                        ? Math.round((item.plannedMinutes / activeSummary.totalPlannedMinutes) * 100)
                        : 0;
                    return (
                      <div key={item.key} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate font-medium">{item.label}</span>
                          <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">
                            ({item.blocksCount}x)
                          </span>
                        </div>
                        <span className="font-mono-tabular font-semibold whitespace-nowrap shrink-0">
                          {formatDurationHM(item.plannedMinutes)} · {share}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-[22px] liquid-glass p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-display font-bold">Distribuição por matéria</h3>
              {activeSummary.bySubject.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)]">Nenhuma matéria alocada ainda.</p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {activeSummary.bySubject.map((item) => {
                    const share =
                      activeSummary.totalPlannedMinutes > 0
                        ? Math.round((item.plannedMinutes / activeSummary.totalPlannedMinutes) * 100)
                        : 0;
                    return (
                      <div key={item.key} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate font-medium">{item.label}</span>
                        </div>
                        <span className="font-mono-tabular font-semibold whitespace-nowrap shrink-0">
                          {formatDurationHM(item.plannedMinutes)} · {share}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== PRINTABLE PDF WORD-STYLE TABLE (ONLY IN @media print) ==================== */}
      {payload && activeSummary && (
        <section className="hidden print:block text-gray-900 space-y-3">
          <div className="flex items-end justify-between border-b-2 border-gray-800 pb-2">
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                Cronograma Semanal de Estudos{studentName ? ` — ${studentName}` : ''}
              </h1>
              <p className="text-[11px] text-gray-600">
                {viewMode === 'template'
                  ? 'Semana Padrão Fixa (modelo recorrente)'
                  : `Semana de ${formatDateShortBR(payload.weekStart)} a ${formatDateShortBR(payload.weekEnd)}`}
              </p>
            </div>
            <div className="text-right text-[11px] font-mono-tabular">
              <div className="font-bold">
                Carga total: {formatDurationHM(activeSummary.totalPlannedMinutes)} · {activeSummary.totalBlocks} blocos
              </div>
              <div className="text-gray-600">
                Dia mais pesado:{' '}
                {activeSummary.heaviestDay
                  ? `${activeSummary.heaviestDay.label.replace('-feira', '')} (${formatDurationHM(activeSummary.heaviestDay.plannedMinutes)})`
                  : '—'}
              </div>
            </div>
          </div>

          <table className="w-full border-collapse border border-gray-400 table-fixed text-[9.5px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="w-[78px] border border-gray-400 px-1.5 py-1.5 text-left font-bold">
                  Horário
                </th>
                {WEEKLY_DAYS_META.map((dayMeta) => {
                  const dayDateIso = addDaysISO(payload.weekStart, dayMeta.dayOfWeek - 1);
                  const daySum = activeSummary.days[dayMeta.dayOfWeek - 1];
                  return (
                    <th key={`print-th-${dayMeta.dayOfWeek}`} className="border border-gray-400 px-1.5 py-1.5 text-left">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold">{dayMeta.label.replace('-feira', '')}</span>
                        <span className="font-mono-tabular text-[8.5px] text-gray-600">
                          {daySum && daySum.plannedMinutes > 0 ? formatDurationHM(daySum.plannedMinutes) : '—'}
                        </span>
                      </div>
                      {viewMode === 'week' && (
                        <div className="text-[8px] font-normal text-gray-500 font-mono-tabular">
                          {formatDateShortBR(dayDateIso)}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row) => (
                <tr key={`print-row-${row.slot.id}`}>
                  <td className="border border-gray-400 px-1.5 py-1.5 font-mono-tabular font-semibold bg-gray-50 align-middle">
                    {row.slot.start_time}–{row.slot.end_time}
                  </td>
                  {WEEKLY_DAYS_META.map((dayMeta) => {
                    const cell = row.cells[dayMeta.dayOfWeek];
                    if (!cell || cell.kind === 'spanned') return null;
                    if (cell.kind === 'empty' || cell.items.length === 0) {
                      return <td key={`print-c-${row.slot.id}-${dayMeta.dayOfWeek}`} className="border border-gray-300 px-1.5 py-1.5" />;
                    }
                    return (
                      <td
                        key={`print-c-${row.slot.id}-${dayMeta.dayOfWeek}`}
                        rowSpan={cell.rowSpan}
                        className="border border-gray-400 p-1 align-top"
                      >
                        <div className="space-y-1">
                          {cell.items.map((item) => {
                            const entry = viewMode === 'week' ? (item as WeeklyScheduleEntry) : null;
                            const typeMeta = resolveBlockTypeMeta(item.block_type, customBlockTypes);
                            const accentHex = item.subject_color || item.color || typeMeta.defaultColor;
                            return (
                              <div
                                key={`print-it-${row.slot.id}-${item.id}`}
                                style={{ backgroundColor: hexToRgba(accentHex, 0.12) }}
                                className={`rounded px-1.5 py-1 leading-tight ${
                                  entry?.status === 'missed' ? 'opacity-50 line-through' : ''
                                }`}
                              >
                                <div className="font-bold flex items-center gap-1">
                                  <span
                                    className="inline-block w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: accentHex }}
                                  />
                                  <span>{item.title}</span>
                                </div>
                                <div className="text-[8px] text-gray-700">
                                  {item.front_code
                                    ? `${typeMeta.shortLabel} · ${item.front_code}`
                                    : typeMeta.shortLabel}
                                </div>
                                {entry?.rescheduled_from_day && (
                                  <div className="text-[7.5px] text-gray-700 font-medium">
                                    De {WEEKLY_DAYS_META[entry.rescheduled_from_day - 1]?.shortLabel}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="print-avoid-break border border-gray-300 rounded-lg p-2.5 space-y-2 text-[9px]">
            <div className="font-bold uppercase tracking-wide text-gray-700">
              Legenda Completa de Cores, Tipos de Bloco e Horários
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <div className="font-semibold text-gray-700 mb-1">Tipos de atividade</div>
                <div className="grid grid-cols-2 gap-1">
                  {allBlockTypeOptions.map((meta) => (
                    <div key={`leg-type-${meta.key}`} className="flex items-center gap-1.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.defaultColor }}
                      />
                      <span>{meta.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-semibold text-gray-700 mb-1">Carga por matéria / área</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {activeSummary.bySubject.map((sub) => (
                    <div key={`leg-sub-${sub.key}`} className="inline-flex items-center gap-1">
                      <span
                        className="inline-block w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span>{sub.label}:</span>
                      <span className="font-mono-tabular font-semibold">{formatDurationHM(sub.plannedMinutes)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-semibold text-gray-700 mb-1">Observações da grade</div>
                <p className="text-[8.5px] text-gray-600 leading-snug">
                  Blocos remanejados por falta valem exclusivamente para a semana corrente. Na semana seguinte, o cronograma retorna automaticamente para a Semana Padrão fixa.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}
        </>
      )}

      {/* ==================== CELL INSPECTOR MODAL (WHEN CLICKING FILLED CELL) ==================== */}
      <SpringModal
        open={Boolean(inspectedItem)}
        onClose={() => setInspectedItem(null)}
        ariaLabel="Ações da célula do cronograma"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4"
      >
        {inspectedItem && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 mt-1"
                  style={{
                    backgroundColor:
                      inspectedItem.subject_color ||
                      inspectedItem.color ||
                      resolveBlockTypeMeta(inspectedItem.block_type, customBlockTypes).defaultColor,
                  }}
                />
                <div className="min-w-0">
                  <h2 className="text-lg font-display font-bold leading-snug">{inspectedItem.title}</h2>
                  <p className="text-xs text-[var(--text-secondary)] font-mono-tabular mt-0.5">
                    {WEEKLY_DAYS_META[inspectedItem.day_of_week - 1]?.label} · {inspectedItem.start_time}–{inspectedItem.end_time} (
                    {formatDurationHM(computeBlockDurationMinutes(inspectedItem.start_time, inspectedItem.end_time))})
                  </p>
                  <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                    {resolveBlockTypeMeta(inspectedItem.block_type, customBlockTypes).label}
                    {inspectedItem.subject_name ? ` · ${inspectedItem.subject_name}` : ''}
                    {inspectedItem.front_code
                      ? ` · ${inspectedItem.front_code}${inspectedItem.front_name ? ` (${inspectedItem.front_name})` : ''}`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar detalhes"
                onClick={() => setInspectedItem(null)}
                className="p-2 rounded-full hover:bg-[var(--surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectedItem.notes && (
              <div className="rounded-xl bg-[var(--surface-2)]/70 p-3 text-xs text-[var(--text-secondary)]">
                {inspectedItem.notes}
              </div>
            )}

            {inspectedEntry && (inspectedEntry.feedback_focus || inspectedEntry.feedback_fatigue || inspectedEntry.feedback_note) && (
              <div className="rounded-xl bg-[var(--surface-2)]/70 p-3 text-xs space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  Status: {WEEKLY_ENTRY_STATUS_META[inspectedEntry.status].label}
                </div>
                {(inspectedEntry.feedback_focus || inspectedEntry.feedback_fatigue) && (
                  <div className="text-[var(--text-secondary)] font-mono-tabular">
                    {inspectedEntry.feedback_focus ? `Foco ${inspectedEntry.feedback_focus}/5` : ''}
                    {inspectedEntry.feedback_focus && inspectedEntry.feedback_fatigue ? ' · ' : ''}
                    {inspectedEntry.feedback_fatigue ? `Cansaço ${inspectedEntry.feedback_fatigue}/5` : ''}
                    {inspectedEntry.actual_minutes ? ` · ${formatDurationHM(inspectedEntry.actual_minutes)} estudadas` : ''}
                  </div>
                )}
                {inspectedEntry.feedback_note && (
                  <div className="italic text-[var(--text-tertiary)]">{inspectedEntry.feedback_note}</div>
                )}
              </div>
            )}

            {inspectedEntry && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {inspectedEntry.status !== 'missed' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleQuickToggleMissed(inspectedEntry)}
                      className="px-3.5 py-2.5 rounded-xl bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/25 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <X className="w-4 h-4" />
                      <span>✕ Não fiz (auto-mover)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openFeedbackModal(inspectedEntry, 'missed')}
                      className="px-3.5 py-2.5 rounded-xl bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning)]/25 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>Não fiz (escolher dia)</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleQuickToggleMissed(inspectedEntry)}
                    className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-105 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Desfazer "Não fiz" (restaurar horário)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    openFeedbackModal(
                      inspectedEntry,
                      inspectedEntry.status === 'pending' ? 'done' : inspectedEntry.status
                    )
                  }
                  className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageSquare className="w-4 h-4 text-[var(--accent)]" />
                  <span>Registrar feedback completo (parcial, foco, cansaço, nota)</span>
                </button>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() =>
                  inspectedEntry
                    ? handleDeleteEntry(inspectedEntry)
                    : inspectedTemplate && handleDeleteTemplate(inspectedTemplate)
                }
                className="px-3.5 py-2 rounded-full text-xs font-semibold text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{inspectedEntry ? 'Remover desta semana' : 'Remover da Semana Padrão'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  inspectedEntry
                    ? openEditEntryModal(inspectedEntry)
                    : inspectedTemplate && openEditTemplateModal(inspectedTemplate)
                }
                className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Editar célula</span>
              </button>
            </div>
          </>
        )}
      </SpringModal>

      {/* ==================== ENCAIXAR / EDIT CELL MODAL ==================== */}
      <SpringModal
        open={blockModalOpen}
        onClose={() => setBlockModalOpen(false)}
        ariaLabel={editingEntry || editingTemplate ? 'Editar célula do cronograma' : 'Encaixar horário na tabela'}
        panelClassName="w-full max-w-xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold">
              {editingEntry || editingTemplate ? 'Editar horário na grade' : 'Encaixar horário na tabela'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Escolha o tipo de bloco, a matéria, os dias e o intervalo de horas.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar modal"
            onClick={() => setBlockModalOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveBlock} className="space-y-4">
          {!editingTemplate && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Aplicar em
              </label>
              <SegmentedPills
                groupId="weekly-block-scope"
                value={blockScope}
                onChange={(v) => setBlockScope(v)}
                options={[
                  { value: 'template', label: 'Semana Padrão (toda semana)' },
                  { value: 'week', label: 'Somente esta semana' },
                ]}
                className="bg-[var(--surface-2)]/80 p-1 rounded-full"
              />
            </div>
          )}

          {/* Type & Subject */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">Tipo de bloco</label>
                <button
                  type="button"
                  onClick={() => setInlineNewTypeOpen((v) => !v)}
                  className="text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" /> Novo tipo
                </button>
              </div>
              <LiquidSelect
                value={blockType}
                onChange={handleSelectBlockType}
                options={blockTypeOptions}
                ariaLabel="Tipo de bloco"
                className="w-full"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Matéria vinculada</label>
              <LiquidSelect
                value={blockSubjectId}
                onChange={handleSelectSubject}
                options={subjectOptions}
                ariaLabel="Matéria vinculada"
                className="w-full"
              />
            </div>
          </div>

          {blockType === 'front' && (
            <div className="rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Frente da matéria</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setBlockModalOpen(false);
                    navigate('/frentes');
                  }}
                  className="text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                >
                  <span>Gerenciar frentes</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {filteredModalFronts.length > 0 ? (
                <>
                  <LiquidSelect
                    value={blockFrontId}
                    onChange={handleSelectFront}
                    options={frontSelectOptions}
                    ariaLabel="Frente da matéria"
                    className="w-full"
                  />
                  {selectedModalFront && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] font-mono-tabular pt-0.5">
                      <span>
                        {selectedModalFront.topics_count} tópico(s) do edital · {selectedModalFront.completed_topics_count} dominado(s) ({selectedModalFront.progress_pct}%)
                      </span>
                      <span>
                        Meta: {formatDurationHM(selectedModalFront.weekly_goal_minutes)}/sem
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    {blockSubjectId
                      ? 'Esta matéria ainda não possui frentes cadastradas.'
                      : 'Nenhuma frente de estudo cadastrada ainda.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBlockModalOpen(false);
                      navigate('/frentes');
                    }}
                    className="px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Criar frentes</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {inlineNewTypeOpen && (
            <div className="rounded-2xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="text-xs font-semibold">Criar novo tipo de bloco</div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Ex.: Monitoria, Lista, Flashcards..."
                  value={inlineTypeName}
                  onChange={(e) => setInlineTypeName(e.target.value)}
                  className="flex-1 min-w-[160px] rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs"
                />
                <div className="flex items-center gap-1">
                  {SCHEDULE_COLOR_SWATCHES.slice(0, 6).map((hex) => (
                    <button
                      key={`inline-col-${hex}`}
                      type="button"
                      onClick={() => setInlineTypeColor(hex)}
                      className={`w-5 h-5 rounded-full ${
                        inlineTypeColor === hex ? 'ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--surface-2)]' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCreateInlineCustomType}
                  className="px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  Criar
                </button>
              </div>
            </div>
          )}

          {/* Title */}
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">O que vai estudar / fazer</label>
            <input
              type="text"
              required
              value={blockTitle}
              onChange={(e) => setBlockTitle(e.target.value)}
              placeholder="Ex.: Matemática — Geometria, Simulado ENEM Dia 1, Correção de Natureza..."
              className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm"
            />
          </div>

          {/* Days of week */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
              {editingEntry || editingTemplate ? 'Dia da semana' : 'Dias da semana (selecione 1 ou vários)'}
            </label>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKLY_DAYS_META.map((d) => {
                const selected = blockDays.includes(d.dayOfWeek);
                return (
                  <button
                    key={d.dayOfWeek}
                    type="button"
                    onClick={() => toggleDaySelection(d.dayOfWeek)}
                    className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {d.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Start / End Time + Quick Durations */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Horário inicial</label>
                <LiquidTimePicker
                  required
                  ariaLabel="Horário inicial"
                  value={blockStartTime}
                  onChange={setBlockStartTime}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Horário final</label>
                <LiquidTimePicker
                  required
                  ariaLabel="Horário final"
                  value={blockEndTime}
                  onChange={setBlockEndTime}
                  className="w-full"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[var(--text-tertiary)] inline-flex items-center gap-1 mr-1">
                <Clock className="w-3 h-3" /> Estender duração na tabela:
              </span>
              {DURATION_QUICK_PRESETS.map((p) => (
                <button
                  key={p.mins}
                  type="button"
                  onClick={() => applyDurationPreset(p.mins)}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-mono-tabular font-medium"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Priority & Color */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Prioridade</label>
              <LiquidSelect
                value={blockPriority}
                onChange={(v) => setBlockPriority(v as WeeklyBlockPriority)}
                options={priorityOptions}
                ariaLabel="Prioridade"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Cor da célula</label>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {SCHEDULE_COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Selecionar cor ${hex}`}
                    onClick={() => setBlockColor(hex)}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      blockColor.toUpperCase() === hex.toUpperCase()
                        ? 'scale-110 ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-1)]'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">Observações (opcional)</label>
            <textarea
              rows={2}
              value={blockNotes}
              onChange={(e) => setBlockNotes(e.target.value)}
              placeholder="Ex.: Fazer 30 questões do caderno azul + revisar fórmulas"
              className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-xs resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBlockModalOpen(false)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingBlock}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {savingBlock ? 'Salvando...' : editingEntry || editingTemplate ? 'Salvar alterações' : 'Encaixar na tabela'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== ADD / EDIT TIME SLOT ROW MODAL ==================== */}
      <SpringModal
        open={slotModalOpen}
        onClose={() => setSlotModalOpen(false)}
        ariaLabel={editingSlotId ? 'Editar linha de horário' : 'Adicionar linha de horário'}
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold">
              {editingSlotId ? 'Editar faixa de horário' : 'Adicionar faixa de horário'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Defina o intervalo da linha na tabela (ex.: 08:00 às 09:00).
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setSlotModalOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveSlot} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Início</label>
              <LiquidTimePicker
                required
                ariaLabel="Início da linha"
                value={slotStart}
                onChange={setSlotStart}
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Fim</label>
              <LiquidTimePicker
                required
                ariaLabel="Fim da linha"
                value={slotEnd}
                onChange={setSlotEnd}
                className="w-full"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--text-tertiary)] mr-1">Duração:</span>
            {[45, 60, 90, 120].map((m) => (
              <button
                key={`slot-dur-${m}`}
                type="button"
                onClick={() => {
                  const s = parseTimeToMinutes(slotStart);
                  setSlotEnd(minutesToTimeStr(Math.min(23 * 60 + 55, s + m)));
                }}
                className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-mono-tabular font-medium"
              >
                {formatDurationHM(m)}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2">
            {editingSlotId ? (
              <button
                type="button"
                onClick={() => {
                  const target = configuredTimeSlots.find((s) => s.id === editingSlotId) ?? {
                    id: editingSlotId,
                    start_time: slotStart,
                    end_time: slotEnd,
                  };
                  void handleRemoveSlotRow(target);
                }}
                className="px-3.5 py-2 rounded-full text-xs font-semibold text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remover linha</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSlotModalOpen(false)}
                className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                {editingSlotId ? 'Salvar linha' : 'Adicionar linha'}
              </button>
            </div>
          </div>
        </form>
      </SpringModal>

      {/* ==================== GENERATE TABLE ROWS MODAL ==================== */}
      <SpringModal
        open={generatorModalOpen}
        onClose={() => setGeneratorModalOpen(false)}
        ariaLabel="Gerar faixas de horário da tabela"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold">Gerar grade de horários</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Monte rapidamente todas as linhas da tabela entre dois horários.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setGeneratorModalOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleGenerateTableRange} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Começa às</label>
              <LiquidTimePicker required ariaLabel="Começa às" value={genStart} onChange={setGenStart} className="w-full" />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Termina às</label>
              <LiquidTimePicker required ariaLabel="Termina às" value={genEnd} onChange={setGenEnd} className="w-full" />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">Duração de cada linha</label>
            <LiquidSelect
              value={genStep}
              onChange={setGenStep}
              ariaLabel="Duração de cada linha"
              options={[
                { value: '45', label: '45 minutos por linha' },
                { value: '60', label: '1 hora por linha (padrão)' },
                { value: '90', label: '1h30 por linha' },
                { value: '120', label: '2 horas por linha' },
              ]}
              className="w-full"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGeneratorModalOpen(false)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              Gerar linhas na tabela
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== CUSTOM BLOCK TYPES MANAGER MODAL ==================== */}
      <SpringModal
        open={typesModalOpen}
        onClose={() => setTypesModalOpen(false)}
        ariaLabel="Gerenciar tipos de bloco"
        panelClassName="w-full max-w-lg rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold">Tipos de bloco</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Adicione seus próprios tipos para organizar e resumir a tabela com a sua cara.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setTypesModalOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveCustomTypeFromManager} className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-4 space-y-3">
          <div className="text-xs font-semibold">
            {editingCustomTypeKey ? 'Editar tipo personalizado' : 'Adicionar novo tipo de bloco'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              placeholder="Nome (ex.: Monitoria, Listas...)"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Nome curto na célula (opcional)"
              value={newTypeShort}
              onChange={(e) => setNewTypeShort(e.target.value)}
              className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
            />
          </div>
          <input
            type="text"
            placeholder="Descrição curta (opcional)"
            value={newTypeDesc}
            onChange={(e) => setNewTypeDesc(e.target.value)}
            className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {SCHEDULE_COLOR_SWATCHES.map((hex) => (
                <button
                  key={`mgr-col-${hex}`}
                  type="button"
                  onClick={() => setNewTypeColor(hex)}
                  className={`w-5 h-5 rounded-full ${
                    newTypeColor.toUpperCase() === hex.toUpperCase()
                      ? 'ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--surface-2)]'
                      : ''
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              {editingCustomTypeKey && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCustomTypeKey(null);
                    setNewTypeName('');
                    setNewTypeShort('');
                    setNewTypeDesc('');
                  }}
                  className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] text-xs font-medium"
                >
                  Cancelar edição
                </button>
              )}
              <button
                type="submit"
                className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
              >
                {editingCustomTypeKey ? 'Salvar tipo' : 'Adicionar tipo'}
              </button>
            </div>
          </div>
        </form>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            Tipos personalizados ({customBlockTypes.length})
          </div>
          {customBlockTypes.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)]">
              Nenhum tipo personalizado criado ainda. Use o formulário acima para criar.
            </p>
          ) : (
            <div className="space-y-1.5">
              {customBlockTypes.map((ct) => (
                <div
                  key={ct.key}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: ct.defaultColor }} />
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{ct.label}</div>
                      {ct.description && <div className="text-[11px] text-[var(--text-tertiary)] truncate">{ct.description}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCustomTypeKey(ct.key);
                        setNewTypeName(ct.label);
                        setNewTypeShort(ct.shortLabel);
                        setNewTypeColor(ct.defaultColor);
                        setNewTypeDesc(ct.description || '');
                      }}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface-3)] text-[var(--text-secondary)]"
                      aria-label={`Editar tipo ${ct.label}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomType(ct.key)}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface-3)] text-[var(--text-secondary)] hover:text-[var(--semantic-error)]"
                      aria-label={`Remover tipo ${ct.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border-hairline)]">
            <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5">Tipos padrão do sistema</div>
            <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]">
              {allBlockTypeOptions
                .filter((o) => !o.isCustom)
                .map((b) => (
                  <span key={`builtin-${b.key}`} className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.defaultColor }} />
                    <span>{b.label}</span>
                  </span>
                ))}
            </div>
          </div>
        </div>
      </SpringModal>

      {/* ==================== FEEDBACK & SINGLE-WEEK RESCHEDULE MODAL ==================== */}
      <SpringModal
        open={Boolean(feedbackEntry)}
        onClose={() => setFeedbackEntry(null)}
        ariaLabel="Feedback e remanejamento semanal"
        panelClassName="w-full max-w-lg rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        {feedbackEntry && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-display font-bold">{feedbackEntry.title}</h2>
                <p className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                  {WEEKLY_DAYS_META[feedbackEntry.day_of_week - 1]?.label} · {feedbackEntry.start_time}–{feedbackEntry.end_time}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar modal de feedback"
                onClick={() => setFeedbackEntry(null)}
                className="p-2 rounded-full hover:bg-[var(--surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitFeedback} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Como foi este horário?</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['done', 'Fiz', 'var(--semantic-success)'],
                      ['partial', 'Parcial', 'var(--semantic-warning)'],
                      ['missed', 'Não fiz', 'var(--semantic-error)'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFbStatus(val)}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                        fbStatus === val
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                          : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {fbStatus === 'missed' && (
                <div className="rounded-2xl bg-[var(--accent-soft)]/70 border border-[var(--accent)]/35 p-3.5 space-y-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-[var(--accent)] flex items-center gap-1.5">
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>Jogar para outro dia desta semana</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Vale só para esta semana. Na semana seguinte volta automaticamente ao seu horário fixo.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-start gap-2.5 p-2 rounded-xl bg-[var(--surface-1)]/70 cursor-pointer text-xs">
                      <input
                        type="radio"
                        name="reschedMode"
                        checked={fbRescheduleMode === 'auto'}
                        disabled={!autoSuggestion}
                        onChange={() => setFbRescheduleMode('auto')}
                        className="mt-0.5 accent-[var(--accent)]"
                      />
                      <div className="space-y-0.5">
                        <div className="font-semibold">
                          {autoSuggestion ? 'Encaixe automático em horário livre' : 'Sem horário livre posterior nesta semana'}
                        </div>
                        {autoSuggestion && (
                          <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
                            Sugestão: {WEEKLY_DAYS_META[autoSuggestion.targetDayOfWeek - 1]?.label} ({autoSuggestion.startTime}–{autoSuggestion.endTime})
                          </div>
                        )}
                      </div>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--surface-1)]/70 cursor-pointer text-xs">
                      <input
                        type="radio"
                        name="reschedMode"
                        checked={fbRescheduleMode === 'manual'}
                        onChange={() => setFbRescheduleMode('manual')}
                        className="accent-[var(--accent)]"
                      />
                      <span className="font-semibold">Escolher dia e horário manualmente nesta semana</span>
                    </label>

                    {fbRescheduleMode === 'manual' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 pl-5">
                        <LiquidSelect
                          value={String(fbManualDay)}
                          onChange={(v) => setFbManualDay(Number(v))}
                          options={daySelectOptions}
                          ariaLabel="Dia destino"
                          className="sm:col-span-3"
                        />
                        <LiquidTimePicker
                          compact
                          required
                          ariaLabel="Horário inicial do reagendamento"
                          value={fbManualStart}
                          onChange={setFbManualStart}
                          className="w-full bg-[var(--surface-1)]"
                        />
                        <LiquidTimePicker
                          compact
                          required
                          ariaLabel="Horário final do reagendamento"
                          value={fbManualEnd}
                          onChange={setFbManualEnd}
                          className="w-full bg-[var(--surface-1)]"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--surface-1)]/70 cursor-pointer text-xs">
                      <input
                        type="radio"
                        name="reschedMode"
                        checked={fbRescheduleMode === 'none'}
                        onChange={() => setFbRescheduleMode('none')}
                        className="accent-[var(--accent)]"
                      />
                      <span>Apenas marcar como não estudado (sem mover)</span>
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {fbStatus !== 'missed' && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)]">Foco (1–5)</label>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setFbFocus(n)}
                          className={`flex-1 py-1.5 rounded-xl text-xs font-mono-tabular font-bold border ${
                            fbFocus === n
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                              : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Cansaço / Fadiga (1–5)</label>
                  <div className="flex gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setFbFatigue(n)}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-mono-tabular font-bold border ${
                          fbFatigue === n
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                            : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {fbStatus !== 'missed' && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Minutos realmente estudados</label>
                  <input
                    type="number"
                    min={0}
                    max={900}
                    value={fbActualMin}
                    onChange={(e) => setFbActualMin(e.target.value)}
                    className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm font-mono-tabular"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Observação de feedback (opcional)</label>
                <textarea
                  rows={2}
                  value={fbNote}
                  onChange={(e) => setFbNote(e.target.value)}
                  placeholder="Ex.: Rendeu bem na teoria, mas faltou tempo para revisar as últimas questões"
                  className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-xs resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFeedbackEntry(null)}
                  className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingFeedback}
                  className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
                >
                  {savingFeedback ? 'Salvando...' : fbStatus === 'missed' && fbRescheduleMode !== 'none' ? 'Registrar e jogar na semana' : 'Salvar feedback'}
                </button>
              </div>
            </form>
          </>
        )}
      </SpringModal>

      {/* ==================== CONFIRM RESET WEEK MODAL ==================== */}
      <SpringModal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        ariaLabel="Restaurar semana para a Semana Padrão"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4"
      >
        <div className="space-y-1.5">
          <h2 className="text-lg font-display font-bold">Restaurar grade padrão nesta semana?</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Isso descarta os remanejamentos e feedbacks temporários apenas desta semana e recarrega exatamente os horários fixos da sua <strong>Semana Padrão</strong>.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmResetOpen(false)}
            className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleResetWeekToStandard}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
          >
            Restaurar padrão
          </button>
        </div>
      </SpringModal>

      {/* ==================== CLEAR ALL TABLE MODAL (REQUIRES "APAGAR DADOS") ==================== */}
      <SpringModal
        open={clearTableModalOpen}
        onClose={() => {
          if (!clearingTable) setClearTableModalOpen(false);
        }}
        ariaLabel="Limpar toda a tabela do cronograma"
        panelClassName="w-full max-w-md rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-display font-bold">Limpar toda a tabela?</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Esta ação apaga todas as linhas de horário, todos os blocos da Semana Padrão e todos os horários de todas as semanas. Não é possível desfazer.
            </p>
          </div>
        </div>

        <form onSubmit={handleClearAllTable} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">
              Para confirmar, digite <span className="font-mono font-bold text-[var(--semantic-error)]">APAGAR DADOS</span> em maiúsculo:
            </label>
            <input
              type="text"
              autoFocus
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="APAGAR DADOS"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] focus:border-[var(--semantic-error)] focus:outline-none text-sm font-mono font-semibold"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={clearingTable}
              onClick={() => setClearTableModalOpen(false)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={clearingTable || clearConfirmText.trim() !== 'APAGAR DADOS'}
              className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold disabled:opacity-45"
            >
              {clearingTable ? 'Apagando...' : 'Apagar toda a tabela'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== RIGHT-CLICK CONTEXT MENU (COPY / PASTE / EDIT) ==================== */}
      {contextMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            aria-label="Ações da célula"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{
              position: 'fixed',
              top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 220)),
              left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 236)),
              zIndex: 130,
            }}
            className="w-56 rounded-2xl liquid-popover p-1.5 shadow-xl border border-[var(--border-hairline)] space-y-0.5 text-xs"
          >
            {contextMenu.item ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleCopyCellBlock(contextMenu.item!)}
                  className="w-full px-3 py-2 rounded-xl text-left font-medium hover:bg-[var(--surface-2)] flex items-center gap-2 transition-colors"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Copiar</span>
                </button>
                {copiedCellBlock && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() =>
                      void handlePasteToCell(contextMenu.dayOfWeek, contextMenu.startTime, contextMenu.endTime)
                    }
                    className="w-full px-3 py-2 rounded-xl text-left font-medium hover:bg-[var(--surface-2)] flex items-center gap-2 transition-colors"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    <span className="truncate">Colar &ldquo;{copiedCellBlock.title}&rdquo;</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = contextMenu.item!;
                    setContextMenu(null);
                    if (viewMode === 'week') openEditEntryModal(target as WeeklyScheduleEntry);
                    else openEditTemplateModal(target as WeeklyScheduleTemplate);
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left font-medium hover:bg-[var(--surface-2)] flex items-center gap-2 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Editar horário</span>
                </button>
                <div className="my-1 border-t border-[var(--border-hairline)]/70" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = contextMenu.item!;
                    setContextMenu(null);
                    if (viewMode === 'week') void handleDeleteEntry(target as WeeklyScheduleEntry);
                    else void handleDeleteTemplate(target as WeeklyScheduleTemplate);
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left font-medium text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10 flex items-center gap-2 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir</span>
                </button>
              </>
            ) : (
              <>
                {copiedCellBlock && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() =>
                      void handlePasteToCell(contextMenu.dayOfWeek, contextMenu.startTime, contextMenu.endTime)
                    }
                    className="w-full px-3 py-2 rounded-xl text-left font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] flex items-center gap-2 transition-colors"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Colar &ldquo;{copiedCellBlock.title}&rdquo;</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { dayOfWeek, startTime, endTime } = contextMenu;
                    setContextMenu(null);
                    openCreateModal(dayOfWeek, { startTime, endTime });
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left font-medium hover:bg-[var(--surface-2)] flex items-center gap-2 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Encaixar novo horário</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
