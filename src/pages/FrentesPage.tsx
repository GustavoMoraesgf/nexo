import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { ALL_SYLLABUS_TOPICS, type SyllabusTopicItem } from '../shared/syllabusData';
import {
  FRONT_COLOR_SWATCHES,
  FRONT_TOPIC_STATUS_META,
  nextFrontCode,
  normalizeTextFold,
  resolveCanonicalDisciplineKey,
} from '../shared/studyFronts';
import type {
  ExamBoard,
  StudyFrontRecord,
  StudyFrontsOverviewPayload,
  StudyFrontSuggestionGroup,
  StudyFrontTopicItem,
  StudyFrontTopicStatus,
  Subject,
} from '../shared/types';

const BOARD_LABELS: Record<ExamBoard, string> = {
  ENEM: 'ENEM',
  UNIRV: 'UniRV Medicina',
  UFG: 'UFG',
  FUVEST: 'FUVEST USP',
  CUSTOM: 'Personalizado',
};

function formatMinutesHM(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}min`;
  if (rem === 0) return `${h}h`;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

interface DraftSelectedTopic {
  key: string; // syllabus_key or custom:<random>
  syllabus_key: string | null;
  custom_title: string | null;
  title: string;
  board: ExamBoard | null;
  macro_topic: string | null;
  incidence_label: string | null;
}

export function FrentesPage() {
  const { navigate, pushToast, bumpData, dataVersion } = useAppStore();

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<StudyFrontsOverviewPayload | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [boardFilter, setBoardFilter] = useState<'ALL' | ExamBoard>('ALL');
  const [showArchived, setShowArchived] = useState<'active' | 'archived'>('active');
  const [expandedFrontIds, setExpandedFrontIds] = useState<Record<number, boolean>>({});

  // Manual Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingFront, setEditingFront] = useState<StudyFrontRecord | null>(null);
  const [formSubjectId, setFormSubjectId] = useState<string>('');
  const [formCode, setFormCode] = useState('Frente A');
  const [formName, setFormName] = useState('');
  const [formBoard, setFormBoard] = useState<ExamBoard | 'NONE'>('ENEM');
  const [formProfessor, setFormProfessor] = useState('');
  const [formMaterial, setFormMaterial] = useState('');
  const [formWeeklyGoalMin, setFormWeeklyGoalMin] = useState<number>(180);
  const [formColor, setFormColor] = useState<string>('#8B5CF6');
  const [formDescription, setFormDescription] = useState('');
  const [formTopics, setFormTopics] = useState<DraftSelectedTopic[]>([]);
  const [savingEditor, setSavingEditor] = useState(false);

  // Edital Multi-Topic Picker inside Create/Edit Modal
  const [pickerBoard, setPickerBoard] = useState<'ALL' | ExamBoard>('ENEM');
  const [pickerMatchSubjectOnly, setPickerMatchSubjectOnly] = useState(true);
  const [pickerQuery, setPickerQuery] = useState('');
  const [customTopicDraft, setCustomTopicDraft] = useState('');

  // Quick Add Edital Topics Modal for an existing front card
  const [quickTopicsFront, setQuickTopicsFront] = useState<StudyFrontRecord | null>(null);
  const [quickSelectedKeys, setQuickSelectedKeys] = useState<string[]>([]);
  const [quickCustomTopic, setQuickCustomTopic] = useState('');
  const [quickBoard, setQuickBoard] = useState<'ALL' | ExamBoard>('ALL');
  const [quickQuery, setQuickQuery] = useState('');
  const [quickMatchSubjectOnly, setQuickMatchSubjectOnly] = useState(true);
  const [savingQuickTopics, setSavingQuickTopics] = useState(false);

  // System Smart Suggestions Wizard Modal
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<'config' | 'preview'>('config');
  const [wizardBoard, setWizardBoard] = useState<ExamBoard>('ENEM');
  const [wizardSelectedSubjects, setWizardSelectedSubjects] = useState<Record<number, boolean>>({});
  const [wizardFrontCounts, setWizardFrontCounts] = useState<Record<number, number>>({});
  const [generatingSuggestions, setGeneratingSuggestions] = useState(false);
  const [suggestionGroups, setSuggestionGroups] = useState<StudyFrontSuggestionGroup[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, subs] = await Promise.all([
        api.get<StudyFrontsOverviewPayload>('/study-fronts'),
        api.get<Subject[]>('/subjects'),
      ]);
      setOverview(ov);
      const activeSubs = subs.filter((s) => !s.deleted_at && !s.archived);
      setSubjects(activeSubs);
      setWizardSelectedSubjects((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const init: Record<number, boolean> = {};
        activeSubs.forEach((s) => {
          if (s.name.toLowerCase() !== 'leitura') init[s.id] = true;
        });
        return init;
      });
      setWizardFrontCounts((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const init: Record<number, number> = {};
        activeSubs.forEach((s) => {
          init[s.id] = 3;
        });
        return init;
      });
    } catch {
      pushToast({ message: 'Não foi possível carregar as frentes de estudo.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const fronts = overview?.fronts ?? [];

  const filteredFronts = useMemo(() => {
    const q = normalizeTextFold(searchQuery);
    return fronts.filter((f) => {
      if (showArchived === 'active' && f.archived === 1) return false;
      if (showArchived === 'archived' && f.archived === 0) return false;
      if (subjectFilter !== 'all') {
        if (subjectFilter === 'none') {
          if (f.subject_id !== null) return false;
        } else if (String(f.subject_id) !== subjectFilter) {
          return false;
        }
      }
      if (boardFilter !== 'ALL' && f.board !== boardFilter) return false;
      if (q) {
        const hay = normalizeTextFold(
          `${f.code} ${f.name} ${f.subject_name || ''} ${f.professor || ''} ${f.description || ''} ${f.topics
            .map((t) => t.title)
            .join(' ')}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fronts, showArchived, subjectFilter, boardFilter, searchQuery]);

  // Group filtered fronts cleanly by subject
  const groupedBySubject = useMemo(() => {
    const groupsMap = new Map<
      string,
      {
        key: string;
        subjectId: number | null;
        subjectName: string;
        subjectColor: string;
        fronts: StudyFrontRecord[];
      }
    >();

    for (const f of filteredFronts) {
      const key = f.subject_id ? `sub-${f.subject_id}` : 'sub-none';
      const existing = groupsMap.get(key);
      if (existing) {
        existing.fronts.push(f);
      } else {
        groupsMap.set(key, {
          key,
          subjectId: f.subject_id,
          subjectName: f.subject_name || 'Sem matéria vinculada',
          subjectColor: f.subject_color || f.color || '#8B5CF6',
          fronts: [f],
        });
      }
    }

    return Array.from(groupsMap.values());
  }, [filteredFronts]);

  // Helper: Filter syllabus topics for picker
  const filterSyllabusForPicker = useCallback(
    (subjectIdStr: string, board: 'ALL' | ExamBoard, matchOnly: boolean, query: string) => {
      const sub = subjects.find((s) => String(s.id) === subjectIdStr);
      const canonical = sub ? resolveCanonicalDisciplineKey(sub.name) : null;
      const q = normalizeTextFold(query);
      const terms = q ? q.split(/\s+/).filter(Boolean) : [];

      return ALL_SYLLABUS_TOPICS.filter((t) => {
        if (board !== 'ALL' && t.board !== board) return false;
        if (matchOnly && canonical) {
          const tCanon = resolveCanonicalDisciplineKey(t.discipline);
          const tNorm = normalizeTextFold(t.discipline);
          const mNorm = normalizeTextFold(t.macroTopic);
          const matched =
            tCanon === canonical ||
            tNorm.includes(canonical) ||
            canonical.includes(tNorm) ||
            mNorm.includes(canonical) ||
            (canonical === 'linguagens' && (tNorm.includes('linguagens') || tNorm.includes('portuguesa'))) ||
            (canonical === 'literatura' && tNorm.includes('literatura'));
          if (!matched) return false;
        }
        if (terms.length > 0) {
          const hay = normalizeTextFold(`${t.title} ${t.macroTopic} ${t.discipline} ${t.board}`);
          if (!terms.every((term) => hay.includes(term))) return false;
        }
        return true;
      }).slice(0, 80);
    },
    [subjects]
  );

  const pickerFilteredTopics = useMemo(
    () => filterSyllabusForPicker(formSubjectId, pickerBoard, pickerMatchSubjectOnly, pickerQuery),
    [filterSyllabusForPicker, formSubjectId, pickerBoard, pickerMatchSubjectOnly, pickerQuery]
  );

  const quickFilteredTopics = useMemo(
    () =>
      quickTopicsFront
        ? filterSyllabusForPicker(
            quickTopicsFront.subject_id ? String(quickTopicsFront.subject_id) : '',
            quickBoard,
            quickMatchSubjectOnly,
            quickQuery
          )
        : [],
    [filterSyllabusForPicker, quickTopicsFront, quickBoard, quickMatchSubjectOnly, quickQuery]
  );

  const openCreateModal = (prefillSubjectId?: number | null) => {
    setEditingFront(null);
    const subId = prefillSubjectId ?? (subjects[0]?.id ?? null);
    const subIdStr = subId ? String(subId) : '';
    const sub = subjects.find((s) => s.id === subId);
    const sameSubjectFronts = fronts.filter((f) => f.archived === 0 && f.subject_id === subId);
    setFormSubjectId(subIdStr);
    setFormCode(nextFrontCode(sameSubjectFronts.map((f) => f.code)));
    setFormName('');
    setFormBoard('ENEM');
    setFormProfessor('');
    setFormMaterial('');
    setFormWeeklyGoalMin(180);
    setFormColor(sub?.color || FRONT_COLOR_SWATCHES[sameSubjectFronts.length % FRONT_COLOR_SWATCHES.length]);
    setFormDescription('');
    setFormTopics([]);
    setPickerBoard('ENEM');
    setPickerMatchSubjectOnly(Boolean(subId));
    setPickerQuery('');
    setCustomTopicDraft('');
    setEditorOpen(true);
  };

  const openEditModal = (front: StudyFrontRecord) => {
    setEditingFront(front);
    setFormSubjectId(front.subject_id ? String(front.subject_id) : '');
    setFormCode(front.code);
    setFormName(front.name);
    setFormBoard(front.board ?? 'NONE');
    setFormProfessor(front.professor || '');
    setFormMaterial(front.material_name || '');
    setFormWeeklyGoalMin(front.weekly_goal_minutes || 180);
    setFormColor(front.color || '#8B5CF6');
    setFormDescription(front.description || '');
    setFormTopics(
      front.topics.map((t, idx) => ({
        key: t.syllabus_key || `custom-${t.id}-${idx}`,
        syllabus_key: t.syllabus_key,
        custom_title: t.custom_title,
        title: t.title,
        board: t.board,
        macro_topic: t.macro_topic,
        incidence_label: t.incidence_label,
      }))
    );
    setPickerBoard(front.board ?? 'ENEM');
    setPickerMatchSubjectOnly(Boolean(front.subject_id));
    setPickerQuery('');
    setCustomTopicDraft('');
    setEditorOpen(true);
  };

  const handleChangeFormSubject = (nextId: string) => {
    setFormSubjectId(nextId);
    const sub = subjects.find((s) => String(s.id) === nextId);
    if (sub) {
      setPickerMatchSubjectOnly(true);
      if (!editingFront) {
        const sameSub = fronts.filter((f) => f.archived === 0 && f.subject_id === sub.id);
        setFormCode(nextFrontCode(sameSub.map((f) => f.code)));
        setFormColor(sub.color);
      }
    } else {
      setPickerMatchSubjectOnly(false);
    }
  };

  const toggleDraftTopic = (item: SyllabusTopicItem) => {
    setFormTopics((prev) => {
      const exists = prev.some((t) => t.syllabus_key === item.key);
      if (exists) {
        return prev.filter((t) => t.syllabus_key !== item.key);
      }
      return [
        ...prev,
        {
          key: item.key,
          syllabus_key: item.key,
          custom_title: null,
          title: item.title,
          board: item.board,
          macro_topic: item.macroTopic,
          incidence_label: item.incidenceLabel,
        },
      ];
    });
  };

  const addAllFilteredTopicsToDraft = () => {
    setFormTopics((prev) => {
      const existing = new Set(prev.map((p) => p.syllabus_key).filter(Boolean));
      const additions: DraftSelectedTopic[] = [];
      for (const item of pickerFilteredTopics) {
        if (existing.has(item.key)) continue;
        existing.add(item.key);
        additions.push({
          key: item.key,
          syllabus_key: item.key,
          custom_title: null,
          title: item.title,
          board: item.board,
          macro_topic: item.macroTopic,
          incidence_label: item.incidenceLabel,
        });
      }
      return [...prev, ...additions];
    });
  };

  const addCustomTopicToDraft = () => {
    const clean = customTopicDraft.trim();
    if (!clean) return;
    setFormTopics((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        syllabus_key: null,
        custom_title: clean,
        title: clean,
        board: null,
        macro_topic: 'Personalizado',
        incidence_label: null,
      },
    ]);
    setCustomTopicDraft('');
  };

  const handleSaveFront = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) {
      pushToast({ message: 'Informe o nome ou ênfase da frente.', tone: 'warning' });
      return;
    }

    setSavingEditor(true);
    try {
      const payload = {
        subject_id: formSubjectId ? Number(formSubjectId) : null,
        code: formCode.trim() || 'Frente A',
        name: cleanName,
        board: formBoard === 'NONE' ? null : formBoard,
        description: formDescription.trim() || null,
        professor: formProfessor.trim() || null,
        material_name: formMaterial.trim() || null,
        color: formColor,
        weekly_goal_minutes: Math.max(0, Number(formWeeklyGoalMin) || 0),
        topics: formTopics.map((t) => ({
          syllabus_key: t.syllabus_key,
          custom_title: t.custom_title,
        })),
      };

      if (editingFront) {
        await api.patch(`/study-fronts/${editingFront.id}`, payload);
        pushToast({ message: `${payload.code} — ${payload.name} atualizada!`, tone: 'success' });
      } else {
        await api.post('/study-fronts', payload);
        pushToast({ message: `${payload.code} — ${payload.name} criada!`, tone: 'success' });
      }
      setEditorOpen(false);
      bumpData();
      await loadData();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao salvar frente.', tone: 'error' });
    } finally {
      setSavingEditor(false);
    }
  };

  const handleCycleTopicStatus = async (front: StudyFrontRecord, topic: StudyFrontTopicItem) => {
    const nextStatus = FRONT_TOPIC_STATUS_META[topic.status]?.next ?? 'estudando';
    try {
      await api.patch(`/study-fronts/${front.id}/topics/${topic.id}`, { status: nextStatus });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Não foi possível atualizar o status do tópico.', tone: 'error' });
    }
  };

  const handleRemoveTopicFromFront = async (frontId: number, topicId: number) => {
    try {
      await api.del(`/study-fronts/${frontId}/topics/${topicId}`);
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao remover tópico da frente.', tone: 'error' });
    }
  };

  const handleToggleArchiveFront = async (front: StudyFrontRecord) => {
    try {
      await api.patch(`/study-fronts/${front.id}`, { archived: front.archived === 1 ? 0 : 1 });
      pushToast({
        message: front.archived === 1 ? `${front.code} restaurada.` : `${front.code} arquivada.`,
        tone: 'info',
      });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao atualizar arquivo da frente.', tone: 'error' });
    }
  };

  const handleDeleteFront = async (front: StudyFrontRecord) => {
    try {
      await api.del(`/study-fronts/${front.id}`);
      pushToast({ message: `${front.code} — ${front.name} removida.`, tone: 'info' });
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao excluir frente.', tone: 'error' });
    }
  };

  const openQuickAddTopicsModal = (front: StudyFrontRecord) => {
    setQuickTopicsFront(front);
    setQuickSelectedKeys([]);
    setQuickCustomTopic('');
    setQuickBoard(front.board ?? 'ALL');
    setQuickQuery('');
    setQuickMatchSubjectOnly(Boolean(front.subject_id));
  };

  const handleSaveQuickTopics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTopicsFront) return;
    if (quickSelectedKeys.length === 0 && !quickCustomTopic.trim()) {
      pushToast({ message: 'Selecione ao menos um tópico do edital ou digite um assunto.', tone: 'warning' });
      return;
    }
    setSavingQuickTopics(true);
    try {
      await api.post(`/study-fronts/${quickTopicsFront.id}/topics`, {
        syllabusKeys: quickSelectedKeys,
        customTitle: quickCustomTopic.trim() || undefined,
      });
      pushToast({ message: 'Tópicos vinculados à frente!', tone: 'success' });
      setQuickTopicsFront(null);
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao adicionar tópicos.', tone: 'error' });
    } finally {
      setSavingQuickTopics(false);
    }
  };

  const handleScheduleFront = (front: StudyFrontRecord) => {
    try {
      window.sessionStorage.setItem('nexo:schedule-prefill-front-id', String(front.id));
    } catch {
      // ignore storage errors
    }
    navigate('/cronograma');
  };

  // Wizard actions
  const applyGlobalFrontCountToSelected = (count: number) => {
    setWizardFrontCounts((prev) => {
      const next = { ...prev };
      for (const s of subjects) {
        if (wizardSelectedSubjects[s.id]) {
          next[s.id] = count;
        }
      }
      return next;
    });
  };

  const handleGenerateSuggestions = async () => {
    const selectedList = subjects.filter((s) => wizardSelectedSubjects[s.id]);
    if (selectedList.length === 0) {
      pushToast({ message: 'Selecione ao menos uma matéria para sugerir frentes.', tone: 'warning' });
      return;
    }
    setGeneratingSuggestions(true);
    try {
      const res = await api.post<{ groups: StudyFrontSuggestionGroup[] }>('/study-fronts/suggest', {
        board: wizardBoard,
        requests: selectedList.map((s) => ({
          subjectId: s.id,
          subjectName: s.name,
          subjectColor: s.color,
          areaHint: s.area,
          frontCount: wizardFrontCounts[s.id] ?? 3,
        })),
      });
      setSuggestionGroups(res.groups);
      setWizardStep('preview');
    } catch {
      pushToast({ message: 'Não foi possível gerar sugestões do edital.', tone: 'error' });
    } finally {
      setGeneratingSuggestions(false);
    }
  };

  const updateSuggestedFrontField = (
    groupIdx: number,
    frontIdx: number,
    patch: Partial<{ code: string; name: string; weekly_goal_minutes: number }>
  ) => {
    setSuggestionGroups((prev) =>
      prev.map((g, gi) =>
        gi === groupIdx
          ? {
              ...g,
              fronts: g.fronts.map((f, fi) => (fi === frontIdx ? { ...f, ...patch } : f)),
            }
          : g
      )
    );
  };

  const removeTopicFromSuggestion = (groupIdx: number, frontIdx: number, syllabusKey: string) => {
    setSuggestionGroups((prev) =>
      prev.map((g, gi) =>
        gi === groupIdx
          ? {
              ...g,
              fronts: g.fronts.map((f, fi) =>
                fi === frontIdx
                  ? { ...f, topics: f.topics.filter((t) => t.syllabus_key !== syllabusKey) }
                  : f
              ),
            }
          : g
      )
    );
  };

  const removeFrontFromSuggestion = (groupIdx: number, frontIdx: number) => {
    setSuggestionGroups((prev) =>
      prev
        .map((g, gi) =>
          gi === groupIdx
            ? { ...g, fronts: g.fronts.filter((_, fi) => fi !== frontIdx) }
            : g
        )
        .filter((g) => g.fronts.length > 0)
    );
  };

  const totalSuggestedFrontsCount = useMemo(
    () => suggestionGroups.reduce((acc, g) => acc + g.fronts.length, 0),
    [suggestionGroups]
  );

  const handleConfirmSuggestedBatch = async () => {
    const flatFronts = suggestionGroups.flatMap((g) =>
      g.fronts.map((f) => ({
        subject_id: g.subject_id,
        code: f.code.trim() || 'Frente A',
        name: f.name.trim() || `${g.subject_name}`,
        board: f.board,
        description: f.description,
        color: f.color,
        weekly_goal_minutes: f.weekly_goal_minutes,
        topics: f.topics.map((t) => ({ syllabus_key: t.syllabus_key })),
      }))
    );

    if (flatFronts.length === 0) {
      pushToast({ message: 'Nenhuma frente restante para criar.', tone: 'warning' });
      return;
    }

    setSavingBatch(true);
    try {
      const res = await api.post<{ ok: boolean; createdCount: number }>('/study-fronts/batch-create', {
        fronts: flatFronts,
      });
      pushToast({
        message: `${res.createdCount} frentes organizadas e vinculadas ao edital com sucesso!`,
        tone: 'success',
      });
      setWizardOpen(false);
      setWizardStep('config');
      bumpData();
      await loadData();
    } catch {
      pushToast({ message: 'Erro ao salvar as frentes sugeridas.', tone: 'error' });
    } finally {
      setSavingBatch(false);
    }
  };

  const subjectSelectOptions = useMemo(
    () => [
      { value: '', label: 'Sem matéria específica' },
      ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
    ],
    [subjects]
  );

  const boardSelectOptions = [
    { value: 'ENEM', label: 'ENEM' },
    { value: 'UNIRV', label: 'UniRV Medicina' },
    { value: 'UFG', label: 'UFG' },
    { value: 'NONE', label: 'Edital livre / pessoal' },
  ];

  const summary = overview?.summary;

  return (
    <div className="space-y-6 pb-8">
      {/* ==================== TOP HEADER ==================== */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight">
            Frentes de Estudo
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
            Divida suas matérias em Frente A, Frente B, Frente C e quantas divisões precisar — conectadas ao edital e ao Cronograma Semanal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setWizardStep('config');
              setWizardOpen(true);
            }}
            className="px-4 py-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] hover:border-[var(--accent)]/50 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Gerar frentes pelo edital</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm hover:brightness-105 transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova frente</span>
          </button>
        </div>
      </div>

      {/* ==================== KPI STRIP ==================== */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">Frentes ativas</div>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {summary.activeFronts}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
              {summary.subjectsWithFrontsCount} matéria(s) organizadas
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">Tópicos do edital</div>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {summary.completedTopics}
              <span className="text-sm font-normal text-[var(--text-tertiary)]">
                /{summary.totalTopics}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)]">
              tópicos marcados como dominados
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">Progresso médio</div>
            <div className="text-2xl font-display font-bold font-mono-tabular text-[var(--accent)]">
              {summary.avgProgressPct}%
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)]">
              conclusão consolidada
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">Alocado no cronograma</div>
            <div className="text-2xl font-display font-bold font-mono-tabular">
              {formatMinutesHM(summary.weeklyPlannedMinutes)}
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)]">
              por semana em blocos de frente
            </div>
          </div>
        </div>
      )}

      {/* ==================== FILTER TOOLBAR ==================== */}
      <div className="rounded-[20px] liquid-glass p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar frente, matéria ou assunto..."
              className="w-full rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] pl-8 pr-3 py-1.5 text-xs"
            />
          </div>

          <div className="w-44">
            <LiquidSelect
              value={subjectFilter}
              onChange={setSubjectFilter}
              ariaLabel="Filtrar por matéria"
              options={[
                { value: 'all', label: 'Todas as matérias' },
                ...subjects.map((s) => ({ value: String(s.id), label: s.name, dotColor: s.color })),
                { value: 'none', label: 'Sem matéria vinculada' },
              ]}
              className="w-full"
            />
          </div>

          <div className="w-40">
            <LiquidSelect
              value={boardFilter}
              onChange={(v) => setBoardFilter(v as 'ALL' | ExamBoard)}
              ariaLabel="Filtrar por edital"
              options={[
                { value: 'ALL', label: 'Todos editais' },
                { value: 'ENEM', label: 'ENEM' },
                { value: 'UNIRV', label: 'UniRV Medicina' },
                { value: 'UFG', label: 'UFG' },
              ]}
              className="w-full"
            />
          </div>
        </div>

        <SegmentedPills
          groupId="fronts-archive-filter"
          value={showArchived}
          onChange={(v) => setShowArchived(v)}
          options={[
            { value: 'active', label: 'Ativas' },
            { value: 'archived', label: 'Arquivadas' },
          ]}
          className="bg-[var(--surface-2)]/80 p-1 rounded-full shrink-0"
        />
      </div>

      {/* ==================== MAIN CONTENT ==================== */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-56 rounded-[22px] liquid-glass animate-pulse p-5" />
          ))}
        </div>
      ) : groupedBySubject.length === 0 ? (
        <div className="rounded-[24px] liquid-glass p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] mx-auto flex items-center justify-center">
            <Layers className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-lg font-display font-bold">
              {fronts.length === 0
                ? 'Nenhuma frente cadastrada ainda'
                : 'Nenhuma frente corresponde aos filtros atuais'}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
              {fronts.length === 0
                ? 'Você pode deixar o sistema dividir automaticamente as matérias do edital em Frente A, B, C (ou quantas quiser), ou montar suas próprias frentes escolhendo os assuntos manualmente.'
                : 'Ajuste a busca, o filtro de matéria ou crie uma nova frente personalizada.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setWizardStep('config');
                setWizardOpen(true);
              }}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Sugerir frentes com o edital</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-2)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Criar frente manualmente</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {groupedBySubject.map((group) => {
            const totalTopicsInGroup = group.fronts.reduce((acc, f) => acc + f.topics_count, 0);
            const completedInGroup = group.fronts.reduce((acc, f) => acc + f.completed_topics_count, 0);
            const plannedMinInGroup = group.fronts.reduce(
              (acc, f) => acc + Math.max(f.template_minutes_per_week, f.scheduled_minutes_this_week),
              0
            );
            const pctGroup = totalTopicsInGroup > 0 ? Math.round((completedInGroup / totalTopicsInGroup) * 100) : 0;

            return (
              <section key={group.key} className="space-y-3">
                {/* Subject section header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: group.subjectColor }}
                    />
                    <h2 className="text-base sm:text-lg font-display font-bold truncate">
                      {group.subjectName}
                    </h2>
                    <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular whitespace-nowrap">
                      · {group.fronts.length} frente(s) · {pctGroup}% ({completedInGroup}/{totalTopicsInGroup} tópicos)
                      {plannedMinInGroup > 0 ? ` · ${formatMinutesHM(plannedMinInGroup)}/sem no cronograma` : ''}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreateModal(group.subjectId)}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nova frente em {group.subjectName}</span>
                  </button>
                </div>

                {/* Fronts grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                  {group.fronts.map((front) => {
                    const isExpanded = Boolean(expandedFrontIds[front.id]);
                    const visibleTopics = isExpanded ? front.topics : front.topics.slice(0, 4);
                    const hasMoreTopics = front.topics.length > 4;
                    const frontPlannedMin = Math.max(
                      front.template_minutes_per_week,
                      front.scheduled_minutes_this_week
                    );

                    return (
                      <article
                        key={front.id}
                        className="rounded-[22px] liquid-glass p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-3.5">
                          {/* Card Top: Title + Quiet Metadata + Actions */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: front.color }}
                                />
                                <h3 className="text-sm sm:text-base font-display font-bold leading-snug">
                                  {front.code} — {front.name}
                                </h3>
                              </div>

                              <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                {front.board && <span>{BOARD_LABELS[front.board] ?? front.board}</span>}
                                {front.professor && (
                                  <>
                                    {front.board && <span>·</span>}
                                    <span>Prof. {front.professor}</span>
                                  </>
                                )}
                                {front.material_name && (
                                  <>
                                    <span>·</span>
                                    <span>{front.material_name}</span>
                                  </>
                                )}
                                <span>·</span>
                                <span className="font-mono-tabular">
                                  Meta {formatMinutesHM(front.weekly_goal_minutes)}/sem
                                </span>
                                {frontPlannedMin > 0 && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono-tabular text-[var(--accent)] font-medium">
                                      Grade {formatMinutesHM(frontPlannedMin)}/sem
                                    </span>
                                  </>
                                )}
                                {front.questions_done_total > 0 && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono-tabular">
                                      {front.questions_done_total}{' '}
                                      {front.questions_done_total === 1 ? 'questão' : 'questões'}
                                      {front.questions_accuracy_pct !== null
                                        ? ` (${front.questions_accuracy_pct}%)`
                                        : ''}
                                    </span>
                                  </>
                                )}
                                {(front.questions_bank_count ?? 0) > 0 && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono-tabular text-[var(--accent)]">
                                      Banco: {front.questions_bank_count} q.
                                      {front.questions_bank_accuracy_pct !== null && front.questions_bank_accuracy_pct !== undefined
                                        ? ` (${front.questions_bank_accuracy_pct}%)`
                                        : ''}
                                      {front.questions_bank_difficulty && (
                                        <span className="text-[var(--text-tertiary)] ml-1">
                                          · {front.questions_bank_difficulty.facil}F/{front.questions_bank_difficulty.media}M/{front.questions_bank_difficulty.dificil}D
                                        </span>
                                      )}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title="Editar frente"
                                aria-label={`Editar ${front.code} ${front.name}`}
                                onClick={() => openEditModal(front)}
                                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title={front.archived === 1 ? 'Restaurar frente' : 'Arquivar frente'}
                                aria-label={front.archived === 1 ? 'Restaurar frente' : 'Arquivar frente'}
                                onClick={() => void handleToggleArchiveFront(front)}
                                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Excluir frente"
                                aria-label={`Excluir ${front.code} ${front.name}`}
                                onClick={() => void handleDeleteFront(front)}
                                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {front.description && (
                            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                              {front.description}
                            </p>
                          )}

                          {/* Progress bar */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                              <span className="text-[var(--text-secondary)]">
                                {front.completed_topics_count}/{front.topics_count} tópico(s) dominado(s)
                                {front.studying_topics_count > 0
                                  ? ` · ${front.studying_topics_count} em curso`
                                  : ''}
                              </span>
                              <span className="font-semibold text-[var(--text-primary)]">
                                {front.progress_pct}%
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${front.progress_pct}%`,
                                  backgroundColor: front.color,
                                }}
                              />
                            </div>
                          </div>

                          {/* Topics list */}
                          <div className="space-y-1 pt-1 border-t border-[var(--border-hairline)]">
                            {front.topics.length === 0 ? (
                              <div className="py-3 text-xs text-[var(--text-tertiary)]">
                                Nenhum tópico vinculado ainda. Adicione assuntos do edital abaixo.
                              </div>
                            ) : (
                              <>
                                {visibleTopics.map((topic) => {
                                  const stMeta = FRONT_TOPIC_STATUS_META[topic.status] ?? FRONT_TOPIC_STATUS_META.pendente;
                                  return (
                                    <div
                                      key={topic.id}
                                      className="group/topic flex items-start justify-between gap-2 py-1.5 border-b last:border-b-0 border-[var(--border-hairline)]/60"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => void handleCycleTopicStatus(front, topic)}
                                        title="Clique para alternar: Pendente → Estudando → Em revisão → Dominado"
                                        className="flex items-start gap-2 text-left min-w-0 flex-1"
                                      >
                                        <span
                                          className={`mt-0.5 shrink-0 ${
                                            topic.status === 'dominado'
                                              ? 'text-[#22C55E]'
                                              : topic.status === 'revisao'
                                                ? 'text-[#38BDF8]'
                                                : topic.status === 'estudando'
                                                  ? 'text-[#F59E0B]'
                                                  : 'text-[var(--text-tertiary)]'
                                          }`}
                                        >
                                          {topic.status === 'dominado' ? (
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                          ) : (
                                            <BookOpen className="w-3.5 h-3.5" />
                                          )}
                                        </span>
                                        <span className="min-w-0">
                                          <span
                                            className={`block text-xs leading-snug ${
                                              topic.status === 'dominado'
                                                ? 'line-through text-[var(--text-tertiary)]'
                                                : 'text-[var(--text-primary)] font-medium'
                                            }`}
                                          >
                                            {topic.title}
                                          </span>
                                          <span className={`block text-[10.5px] ${stMeta.textClass}`}>
                                            {stMeta.label}
                                            {topic.board ? ` · ${topic.board}` : ''}
                                            {topic.incidence_label ? ` · ${topic.incidence_label}` : ''}
                                          </span>
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        title="Remover tópico da frente"
                                        aria-label={`Remover tópico ${topic.title}`}
                                        onClick={() => void handleRemoveTopicFromFront(front.id, topic.id)}
                                        className="opacity-0 group-hover/topic:opacity-100 focus:opacity-100 p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] transition-opacity"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  );
                                })}

                                {hasMoreTopics && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedFrontIds((prev) => ({ ...prev, [front.id]: !isExpanded }))
                                    }
                                    className="w-full pt-1.5 text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center justify-center gap-1"
                                  >
                                    {isExpanded ? (
                                      <>
                                        <ChevronUp className="w-3.5 h-3.5" />
                                        <span>Recolher tópicos</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown className="w-3.5 h-3.5" />
                                        <span>Ver todos os {front.topics.length} tópicos</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Card Footer Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-hairline)]">
                          <button
                            type="button"
                            onClick={() => openQuickAddTopicsModal(front)}
                            className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                            <span>Edital / Tópicos</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleScheduleFront(front)}
                            className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-105 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <CalendarRange className="w-3.5 h-3.5" />
                            <span>Encaixar no cronograma</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* ==================== MODAL 1: CREATE / EDIT FRONT + EDITAL PICKER ==================== */}
      <SpringModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        ariaLabel={editingFront ? 'Editar frente de estudo' : 'Criar nova frente de estudo'}
        panelClassName="w-full max-w-3xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold">
              {editingFront ? `Editar ${editingFront.code}` : 'Criar nova frente de estudo'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Defina a matéria, o nome da frente e selecione os conteúdos direto do edital ou personalize.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar modal"
            onClick={() => setEditorOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveFront} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Matéria</label>
              <LiquidSelect
                value={formSubjectId}
                onChange={handleChangeFormSubject}
                options={subjectSelectOptions}
                ariaLabel="Matéria da frente"
                className="w-full"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Código da frente</label>
              <input
                type="text"
                required
                value={formCode}
                onChange={(e) => setFormCode(e.target.value)}
                placeholder="Ex.: Frente A, Frente 1..."
                className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Edital de referência</label>
              <LiquidSelect
                value={formBoard}
                onChange={(v) => {
                  const val = v as ExamBoard | 'NONE';
                  setFormBoard(val);
                  if (val !== 'NONE') setPickerBoard(val);
                }}
                options={boardSelectOptions}
                ariaLabel="Edital de referência"
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Ênfase / Nome da frente
              </label>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Ex.: Citologia e Genética, Eletrodinâmica..."
                className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Professor (opcional)</label>
                <input
                  type="text"
                  value={formProfessor}
                  onChange={(e) => setFormProfessor(e.target.value)}
                  placeholder="Ex.: Samuel Cunha"
                  className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">Meta min/semana</label>
                <input
                  type="number"
                  min={0}
                  max={2400}
                  step={30}
                  value={formWeeklyGoalMin}
                  onChange={(e) => setFormWeeklyGoalMin(Number(e.target.value) || 0)}
                  className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm font-mono-tabular"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                Apostila / Material (opcional)
              </label>
              <input
                type="text"
                value={formMaterial}
                onChange={(e) => setFormMaterial(e.target.value)}
                placeholder="Ex.: Ferretto Bio A, Poliedro Livro 2"
                className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">Cor da frente</label>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {FRONT_COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Selecionar cor ${hex}`}
                    onClick={() => setFormColor(hex)}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      formColor.toUpperCase() === hex.toUpperCase()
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
            <label className="block text-xs font-semibold text-[var(--text-secondary)]">Descrição / foco</label>
            <input
              type="text"
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              placeholder="Resumo dos blocos e prioridade dentro dessa frente..."
              className="w-full rounded-xl bg-[var(--surface-2)]/85 border border-[var(--border-hairline)] px-3 py-2 text-xs"
            />
          </div>

          {/* Integrated Edital Multi-Topic Selector */}
          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  Tópicos do Edital vinculados ({formTopics.length} selecionado(s))
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Marque os assuntos do edital ENEM, UniRV ou UFG que compõem esta frente.
                </div>
              </div>

              {pickerFilteredTopics.length > 0 && (
                <button
                  type="button"
                  onClick={addAllFilteredTopicsToDraft}
                  className="text-[11px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  + Selecionar todos filtrados ({pickerFilteredTopics.length})
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Filtrar assuntos do edital..."
                  className="w-full rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] pl-8 pr-3 py-1.5 text-xs"
                />
              </div>

              <div className="w-36">
                <LiquidSelect
                  value={pickerBoard}
                  onChange={(v) => setPickerBoard(v as 'ALL' | ExamBoard)}
                  ariaLabel="Edital do seletor"
                  options={[
                    { value: 'ALL', label: 'Todos editais' },
                    { value: 'ENEM', label: 'ENEM' },
                    { value: 'UNIRV', label: 'UniRV' },
                    { value: 'UFG', label: 'UFG' },
                  ]}
                  className="w-full"
                />
              </div>

              {formSubjectId && (
                <button
                  type="button"
                  onClick={() => setPickerMatchSubjectOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                    pickerMatchSubjectOnly
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                      : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  {pickerMatchSubjectOnly ? 'Somente da matéria' : 'Todas as disciplinas'}
                </button>
              )}
            </div>

            <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/40 divide-y divide-[var(--border-hairline)]/60">
              {pickerFilteredTopics.length === 0 ? (
                <div className="p-4 text-center text-xs text-[var(--text-tertiary)]">
                  Nenhum tópico encontrado com este filtro. Desmarque "Somente da matéria" ou mude o edital.
                </div>
              ) : (
                pickerFilteredTopics.map((item) => {
                  const checked = formTopics.some((t) => t.syllabus_key === item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleDraftTopic(item)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                        checked ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-[var(--surface-2)]/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)] truncate">{item.title}</div>
                        <div className="text-[10.5px] text-[var(--text-tertiary)] truncate">
                          {item.board} · {item.discipline} · {item.macroTopic}
                          {item.incidenceLabel ? ` · ${item.incidenceLabel}` : ''}
                        </div>
                      </div>
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          checked
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'border-[var(--border-hairline)]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Add custom topic */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customTopicDraft}
                onChange={(e) => setCustomTopicDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomTopicToDraft();
                  }
                }}
                placeholder="Ou digite um assunto personalizado para adicionar à frente..."
                className="flex-1 rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={addCustomTopicToDraft}
                className="px-3 py-1.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold whitespace-nowrap"
              >
                + Adicionar assunto
              </button>
            </div>

            {/* Selected topics summary strip */}
            {formTopics.length > 0 && (
              <div className="max-h-28 overflow-y-auto space-y-1 pt-1">
                {formTopics.map((t) => (
                  <div
                    key={t.key}
                    className="flex items-center justify-between gap-2 text-xs px-2.5 py-1 rounded-lg bg-[var(--surface-2)]/60"
                  >
                    <span className="truncate">
                      {t.title}
                      {t.board ? ` · ${t.board}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFormTopics((prev) => prev.filter((item) => item.key !== t.key))}
                      className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingEditor}
              className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
            >
              {savingEditor ? 'Salvando...' : editingFront ? 'Salvar alterações' : 'Criar frente'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== MODAL 2: QUICK ADD EDITAL TOPICS TO EXISTING FRONT ==================== */}
      <SpringModal
        open={Boolean(quickTopicsFront)}
        onClose={() => setQuickTopicsFront(null)}
        ariaLabel="Vincular tópicos do edital à frente"
        panelClassName="w-full max-w-2xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto"
      >
        {quickTopicsFront && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-display font-bold">
                  Adicionar tópicos em {quickTopicsFront.code} — {quickTopicsFront.name}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Escolha assuntos do edital para completar o roteiro desta frente.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar modal"
                onClick={() => setQuickTopicsFront(null)}
                className="p-2 rounded-full hover:bg-[var(--surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickTopics} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={quickQuery}
                    onChange={(e) => setQuickQuery(e.target.value)}
                    placeholder="Buscar no edital..."
                    className="w-full rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] pl-8 pr-3 py-1.5 text-xs"
                  />
                </div>
                <div className="w-36">
                  <LiquidSelect
                    value={quickBoard}
                    onChange={(v) => setQuickBoard(v as 'ALL' | ExamBoard)}
                    ariaLabel="Filtrar banca"
                    options={[
                      { value: 'ALL', label: 'Todos editais' },
                      { value: 'ENEM', label: 'ENEM' },
                      { value: 'UNIRV', label: 'UniRV' },
                      { value: 'UFG', label: 'UFG' },
                    ]}
                    className="w-full"
                  />
                </div>
                {quickTopicsFront.subject_id && (
                  <button
                    type="button"
                    onClick={() => setQuickMatchSubjectOnly((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                      quickMatchSubjectOnly
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                        : 'bg-[var(--surface-2)]/70 border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {quickMatchSubjectOnly ? 'Somente da matéria' : 'Todas matérias'}
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/40 divide-y divide-[var(--border-hairline)]/60">
                {quickFilteredTopics.map((item) => {
                  const alreadyInFront = quickTopicsFront.topics.some((t) => t.syllabus_key === item.key);
                  const checked = alreadyInFront || quickSelectedKeys.includes(item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={alreadyInFront}
                      onClick={() =>
                        setQuickSelectedKeys((prev) =>
                          prev.includes(item.key) ? prev.filter((k) => k !== item.key) : [...prev, item.key]
                        )
                      }
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs ${
                        alreadyInFront
                          ? 'opacity-50 cursor-not-allowed'
                          : checked
                            ? 'bg-[var(--accent-soft)]/50'
                            : 'hover:bg-[var(--surface-2)]/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{item.title}</div>
                        <div className="text-[10.5px] text-[var(--text-tertiary)] truncate">
                          {item.board} · {item.discipline} · {item.macroTopic}
                          {alreadyInFront ? ' · Já vinculado' : ''}
                        </div>
                      </div>
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          checked
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'border-[var(--border-hairline)]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={quickCustomTopic}
                onChange={(e) => setQuickCustomTopic(e.target.value)}
                placeholder="Ou digite um assunto personalizado opcional..."
                className="w-full rounded-xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] px-3 py-2 text-xs"
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => setQuickTopicsFront(null)}
                  className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingQuickTopics}
                  className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
                >
                  {savingQuickTopics ? 'Adicionando...' : `Vincular (${quickSelectedKeys.length})`}
                </button>
              </div>
            </form>
          </>
        )}
      </SpringModal>

      {/* ==================== MODAL 3: SYSTEM SMART GENERATOR (SUGERIR FRENTES PELO EDITAL) ==================== */}
      <SpringModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        ariaLabel="Assistente de frentes do sistema"
        panelClassName="w-full max-w-4xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent)]" />
              <span>Sugerir Frentes pelo Edital</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {wizardStep === 'config'
                ? 'Escolha o edital, selecione as matérias e defina quantas frentes deseja para cada uma.'
                : 'Revise, edite nomes ou ajuste tópicos antes de salvar todas as frentes no seu painel.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar assistente"
            onClick={() => setWizardOpen(false)}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {wizardStep === 'config' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Edital base para dividir os assuntos
                </label>
                <SegmentedPills
                  groupId="wizard-board-select"
                  value={wizardBoard}
                  onChange={(v) => setWizardBoard(v)}
                  options={[
                    { value: 'ENEM', label: 'ENEM' },
                    { value: 'UNIRV', label: 'UniRV Medicina' },
                    { value: 'UFG', label: 'UFG' },
                  ]}
                  className="bg-[var(--surface-2)]/80 p-1 rounded-full"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Atalho de divisão rápida
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => applyGlobalFrontCountToSelected(n)}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold font-mono-tabular"
                    >
                      {n} frentes em todas
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                Matérias selecionadas ({subjects.filter((s) => wizardSelectedSubjects[s.id]).length}/{subjects.length})
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<number, boolean> = {};
                    subjects.forEach((s) => {
                      if (s.name.toLowerCase() !== 'leitura') next[s.id] = true;
                    });
                    setWizardSelectedSubjects(next);
                  }}
                  className="font-semibold text-[var(--accent)] hover:underline"
                >
                  Marcar todas
                </button>
                <button
                  type="button"
                  onClick={() => setWizardSelectedSubjects({})}
                  className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                >
                  Limpar seleção
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
              {subjects.map((sub) => {
                const selected = Boolean(wizardSelectedSubjects[sub.id]);
                const fCount = wizardFrontCounts[sub.id] ?? 3;
                return (
                  <div
                    key={sub.id}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-3 transition-colors ${
                      selected
                        ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/25'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/40 opacity-75'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setWizardSelectedSubjects((prev) => ({ ...prev, [sub.id]: !selected }))
                      }
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          selected
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'border-[var(--border-hairline)]'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span className="text-xs font-semibold truncate">{sub.name}</span>
                    </button>

                    {selected && (
                      <div className="flex items-center gap-1 shrink-0">
                        {[1, 2, 3, 4, 5].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() =>
                              setWizardFrontCounts((prev) => ({ ...prev, [sub.id]: cnt }))
                            }
                            className={`w-6 h-6 rounded-lg text-[11px] font-mono-tabular font-semibold transition-colors ${
                              fCount === cnt
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                : 'bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                            title={`${cnt} frente(s) para ${sub.name}`}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={generatingSuggestions}
                onClick={() => void handleGenerateSuggestions()}
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{generatingSuggestions ? 'Gerando frentes...' : 'Gerar sugestão do sistema'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-4 max-h-[58vh] overflow-y-auto pr-1">
              {suggestionGroups.map((group, gIdx) => (
                <div
                  key={`${group.subject_name}-${gIdx}`}
                  className="space-y-2.5 pb-4 border-b last:border-b-0 border-[var(--border-hairline)]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: group.subject_color }}
                    />
                    <span className="text-sm font-display font-bold">{group.subject_name}</span>
                    <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                      · {group.fronts.length} frente(s) · Edital {group.board}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {group.fronts.map((front, fIdx) => (
                      <div
                        key={front.tempId}
                        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/45 p-3 space-y-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={front.code}
                            onChange={(e) =>
                              updateSuggestedFrontField(gIdx, fIdx, { code: e.target.value })
                            }
                            className="w-24 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs font-semibold"
                          />
                          <input
                            type="text"
                            value={front.name}
                            onChange={(e) =>
                              updateSuggestedFrontField(gIdx, fIdx, { name: e.target.value })
                            }
                            className="flex-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] px-2 py-1 text-xs font-semibold"
                          />
                          <button
                            type="button"
                            title="Remover esta frente da sugestão"
                            onClick={() => removeFrontFromSuggestion(gIdx, fIdx)}
                            className="p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="text-[11px] text-[var(--text-secondary)] flex items-center justify-between">
                          <span>{front.topics.length} assunto(s) do edital</span>
                          <span className="font-mono-tabular">
                            Meta {formatMinutesHM(front.weekly_goal_minutes)}/sem
                          </span>
                        </div>

                        {front.topics.length > 0 && (
                          <div className="max-h-28 overflow-y-auto space-y-1 text-[11px]">
                            {front.topics.map((topic) => (
                              <div
                                key={topic.syllabus_key}
                                className="flex items-center justify-between gap-1.5 py-0.5 border-b last:border-b-0 border-[var(--border-hairline)]/40"
                              >
                                <span className="truncate text-[var(--text-primary)]">{topic.title}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeTopicFromSuggestion(gIdx, fIdx, topic.syllabus_key)
                                  }
                                  className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setWizardStep('config')}
                className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-semibold"
              >
                Voltar e ajustar
              </button>

              <button
                type="button"
                disabled={savingBatch || totalSuggestedFrontsCount === 0}
                onClick={() => void handleConfirmSuggestedBatch()}
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {savingBatch
                    ? 'Salvando frentes...'
                    : `Criar ${totalSuggestedFrontsCount} frente(s) selecionada(s)`}
                </span>
              </button>
            </div>
          </div>
        )}
      </SpringModal>
    </div>
  );
}
