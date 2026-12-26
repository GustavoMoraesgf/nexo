import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  Layers,
  ListChecks,
  PenLine,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import {
  CUSTOM_ANNULLED_RULE_META,
  CUSTOM_COLOR_OPTIONS,
  CUSTOM_ICON_OPTIONS,
  CUSTOM_QUESTION_TYPE_META,
  buildEmptyBlueprint,
  computeBlueprintStats,
  computeSectionMaxScore,
  makeCustomId,
  normalizeNameKey,
  roundScore,
  validateCustomBlueprint,
  type CustomAnnulledRule,
  type CustomEssaySlot,
  type CustomExamBlueprint,
  type CustomExamDraft,
  type CustomExamTemplate,
  type CustomQuestionType,
  type CustomSectionDef,
} from '../../shared/customExam';
import type { Subject } from '../../shared/types';
import { CustomExamIcon, CUSTOM_ICON_LABELS } from './CustomExamIcon';
import { SpringModal } from '../MotionPrimitives';

const STEPS = [
  { id: 1, label: 'Dados' },
  { id: 2, label: 'Seções' },
  { id: 3, label: 'Questões' },
  { id: 4, label: 'Pontuação' },
  { id: 5, label: 'Redações' },
  { id: 6, label: 'Revisão' },
] as const;

const DRAFT_LS_KEY = 'nexo:custom-exam-draft-v1';

const ENEM_AREA_OPTIONS: Array<{ value: '' | 'LC' | 'CH' | 'CN' | 'MT' | 'RED' | 'OUTRA'; label: string }> = [
  { value: '', label: 'Sem área ENEM' },
  { value: 'LC', label: 'Linguagens (LC)' },
  { value: 'CH', label: 'Humanas (CH)' },
  { value: 'CN', label: 'Natureza (CN)' },
  { value: 'MT', label: 'Matemática (MT)' },
  { value: 'RED', label: 'Redação' },
  { value: 'OUTRA', label: 'Outra' },
];

export interface CustomExamCreatorModalProps {
  open: boolean;
  onClose: () => void;
  subjects: Subject[];
  initialTemplate?: CustomExamTemplate | null;
  initialPreset?: {
    title: string;
    color: string;
    icon: string;
    board_name: string;
    blueprint: CustomExamBlueprint;
  } | null;
  onSaved: (tpl: CustomExamTemplate, action: 'save' | 'simulado' | 'past') => void;
}

export function CustomExamCreatorModal({
  open,
  onClose,
  subjects,
  initialTemplate = null,
  initialPreset = null,
  onSaved,
}: CustomExamCreatorModalProps) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [boardName, setBoardName] = useState('');
  const [institution, setInstitution] = useState('');
  const [roleOrCourse, setRoleOrCourse] = useState('');
  const [color, setColor] = useState<string>('#8B5CF6');
  const [icon, setIcon] = useState<string>('graduation-cap');
  const [primaryDate, setPrimaryDate] = useState('');
  const [blueprint, setBlueprint] = useState<CustomExamBlueprint>(() => buildEmptyBlueprint());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [autoCreateSubjects, setAutoCreateSubjects] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draftSavedHint, setDraftSavedHint] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<CustomExamDraft | null>(null);

  // Bulk edit state for sections
  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);
  const [bulkWeight, setBulkWeight] = useState('');
  const [bulkGroup, setBulkGroup] = useState('');
  const [bulkQType, setBulkQType] = useState<'' | CustomQuestionType>('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Syllabus input per section
  const [expandedSyllabusSecId, setExpandedSyllabusSecId] = useState<string | null>(null);
  const [newTopicText, setNewTopicText] = useState('');
  const [newTieBreaker, setNewTieBreaker] = useState('');

  const initDoneRef = useRef(false);

  // Load initial state when opened
  useEffect(() => {
    if (!open) {
      initDoneRef.current = false;
      setErrorMsg(null);
      setPendingDraft(null);
      setSelectedSectionIds([]);
      return;
    }
    setStep(1);
    setErrorMsg(null);
    setSelectedSectionIds([]);

    if (initialTemplate) {
      setEditingId(initialTemplate.id);
      setName(initialTemplate.name);
      setBoardName(initialTemplate.board_name ?? '');
      setInstitution(initialTemplate.institution ?? '');
      setRoleOrCourse(initialTemplate.role_or_course ?? '');
      setColor(initialTemplate.color);
      setIcon(initialTemplate.icon);
      setPrimaryDate(initialTemplate.primary_date ?? '');
      setBlueprint(JSON.parse(JSON.stringify(initialTemplate.blueprint)) as CustomExamBlueprint);
      initDoneRef.current = true;
      return;
    }

    if (initialPreset) {
      setEditingId(null);
      setName(initialPreset.title);
      setBoardName(initialPreset.board_name);
      setInstitution('');
      setRoleOrCourse('');
      setColor(initialPreset.color);
      setIcon(initialPreset.icon);
      setPrimaryDate('');
      setBlueprint(JSON.parse(JSON.stringify(initialPreset.blueprint)) as CustomExamBlueprint);
      initDoneRef.current = true;
      return;
    }

    // Creating from scratch — check saved draft
    setEditingId(null);
    setName('');
    setBoardName('');
    setInstitution('');
    setRoleOrCourse('');
    setColor('#8B5CF6');
    setIcon('graduation-cap');
    setPrimaryDate('');
    setBlueprint(buildEmptyBlueprint());
    initDoneRef.current = true;

    let cancelled = false;
    api
      .get<CustomExamDraft | null>('/custom-exams/draft')
      .then((serverDraft) => {
        if (cancelled) return;
        if (serverDraft && serverDraft.blueprint) {
          setPendingDraft(serverDraft);
          return;
        }
        try {
          const raw = window.localStorage.getItem(DRAFT_LS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as CustomExamDraft;
            if (parsed?.blueprint) setPendingDraft(parsed);
          }
        } catch {
          // ignore
        }
      })
      .catch(() => {
        try {
          const raw = window.localStorage.getItem(DRAFT_LS_KEY);
          if (!cancelled && raw) {
            const parsed = JSON.parse(raw) as CustomExamDraft;
            if (parsed?.blueprint) setPendingDraft(parsed);
          }
        } catch {
          // ignore
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialTemplate, initialPreset]);

  // Autosave draft (only when creating a new model)
  useEffect(() => {
    if (!open || !initDoneRef.current || editingId !== null) return;
    const hasContent = name.trim().length > 0 || blueprint.sections.length > 1 || blueprint.essay_slots.length > 0;
    if (!hasContent) return;

    const timer = window.setTimeout(() => {
      const draft: CustomExamDraft = {
        name,
        board_name: boardName,
        institution,
        role_or_course: roleOrCourse,
        color,
        icon,
        primary_date: primaryDate,
        blueprint,
        editing_template_id: null,
        step,
        updated_at: Date.now(),
      };
      try {
        window.localStorage.setItem(DRAFT_LS_KEY, JSON.stringify(draft));
      } catch {
        // ignore quota errors
      }
      api
        .put('/custom-exams/draft', draft)
        .then(() => {
          setDraftSavedHint('Rascunho salvo');
          window.setTimeout(() => setDraftSavedHint(null), 1600);
        })
        .catch(() => {});
    }, 900);

    return () => window.clearTimeout(timer);
  }, [open, editingId, name, boardName, institution, roleOrCourse, color, icon, primaryDate, blueprint, step]);

  const stats = useMemo(() => computeBlueprintStats(blueprint), [blueprint]);
  const issues = useMemo(() => validateCustomBlueprint({ name }, blueprint), [name, blueprint]);
  const blockingIssues = issues.filter((i) => i.level === 'error');
  const warningIssues = issues.filter((i) => i.level === 'warning');

  const activeSubjectsByNorm = useMemo(() => {
    const map = new Map<string, Subject>();
    for (const s of subjects) {
      if (!s.deleted_at) map.set(normalizeNameKey(s.name), s);
    }
    return map;
  }, [subjects]);

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setName(pendingDraft.name || '');
    setBoardName(pendingDraft.board_name || '');
    setInstitution(pendingDraft.institution || '');
    setRoleOrCourse(pendingDraft.role_or_course || '');
    setColor(pendingDraft.color || '#8B5CF6');
    setIcon(pendingDraft.icon || 'graduation-cap');
    setPrimaryDate(pendingDraft.primary_date || '');
    setBlueprint(pendingDraft.blueprint);
    setStep(Math.max(1, Math.min(6, pendingDraft.step || 1)));
    setPendingDraft(null);
  };

  const discardDraft = () => {
    setPendingDraft(null);
    try {
      window.localStorage.removeItem(DRAFT_LS_KEY);
    } catch {
      // ignore
    }
    api.del('/custom-exams/draft').catch(() => {});
  };

  // Phase helpers
  const addPhase = () => {
    const nextIdx = blueprint.phases.length + 1;
    setBlueprint((bp) => ({
      ...bp,
      days_count: Math.max(bp.days_count, nextIdx),
      phases: [
        ...bp.phases,
        {
          id: makeCustomId('ph'),
          name: `${nextIdx}ª Fase`,
          day_index: nextIdx,
          date: null,
          duration_min: 240,
          cutoff_score: null,
        },
      ],
    }));
  };

  // Section helpers
  const addSection = () => {
    const last = blueprint.sections[blueprint.sections.length - 1];
    const nextStart = last ? last.start_question + last.question_count : 1;
    const defaultPhase = last?.phase_id ?? blueprint.phases[0]?.id ?? '';
    setBlueprint((bp) => ({
      ...bp,
      sections: [
        ...bp.sections,
        {
          id: makeCustomId('sec'),
          group_name: last?.group_name ?? 'Conhecimentos Gerais',
          phase_id: defaultPhase,
          name: '',
          subject_id: null,
          enem_area: 'OUTRA',
          question_type: last?.question_type ?? 'mc5',
          start_question: nextStart,
          question_count: 10,
          weight: 1,
          points_per_correct: null,
          penalty_per_wrong: null,
          points_blank: null,
          max_points_override: null,
          min_score: null,
        },
      ],
    }));
  };

  const updateSection = (id: string, patch: Partial<CustomSectionDef>) => {
    setBlueprint((bp) => ({
      ...bp,
      sections: bp.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const duplicateSection = (sec: CustomSectionDef) => {
    const copy: CustomSectionDef = {
      ...sec,
      id: makeCustomId('sec'),
      name: `${sec.name} (cópia)`,
      start_question: sec.start_question + sec.question_count,
    };
    setBlueprint((bp) => ({ ...bp, sections: [...bp.sections, copy] }));
  };

  const removeSection = (id: string) => {
    setBlueprint((bp) => ({
      ...bp,
      sections: bp.sections.filter((s) => s.id !== id),
      syllabus_items: bp.syllabus_items.filter((it) => it.section_id !== id),
    }));
    setSelectedSectionIds((prev) => prev.filter((x) => x !== id));
  };

  const moveSection = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= blueprint.sections.length || fromIdx === toIdx) return;
    setBlueprint((bp) => {
      const next = [...bp.sections];
      const [item] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, item);
      return { ...bp, sections: next };
    });
  };

  const applyBulkEdit = () => {
    if (selectedSectionIds.length === 0) return;
    const sel = new Set(selectedSectionIds);
    setBlueprint((bp) => ({
      ...bp,
      sections: bp.sections.map((s) => {
        if (!sel.has(s.id)) return s;
        return {
          ...s,
          ...(bulkGroup.trim() ? { group_name: bulkGroup.trim() } : {}),
          ...(bulkWeight.trim() && Number(bulkWeight) > 0 ? { weight: Number(bulkWeight) } : {}),
          ...(bulkQType ? { question_type: bulkQType } : {}),
        };
      }),
    }));
    setBulkWeight('');
    setBulkGroup('');
    setBulkQType('');
    setSelectedSectionIds([]);
  };

  const renumberSequentially = () => {
    setBlueprint((bp) => {
      const cursorByPhase = new Map<string, number>();
      const nextSections = bp.sections.map((s) => {
        const cur = cursorByPhase.get(s.phase_id) ?? 1;
        cursorByPhase.set(s.phase_id, cur + Math.max(1, Math.floor(s.question_count || 1)));
        return { ...s, start_question: cur };
      });
      return { ...bp, sections: nextSections };
    });
  };

  const addEssaySlot = () => {
    const slot: CustomEssaySlot = {
      id: makeCustomId('es'),
      title: `Redação ${blueprint.essay_slots.length + 1}`,
      phase_id: blueprint.phases[0]?.id ?? null,
      genre: 'Dissertação argumentativa',
      min_lines: 20,
      max_lines: 30,
      max_score: 100,
      min_score: null,
      criteria: [
        { id: makeCustomId('cr'), name: 'Conteúdo e tema', description: 'Atendimento e repertório', max_points: 40, levels: [0, 10, 20, 30, 40] },
        { id: makeCustomId('cr'), name: 'Estrutura e coesão', description: 'Organização e conectivos', max_points: 30, levels: [0, 10, 20, 30] },
        { id: makeCustomId('cr'), name: 'Norma culta', description: 'Gramática e ortografia', max_points: 30, levels: [0, 10, 20, 30] },
      ],
      penalties: [],
      zero_reasons: ['Fuga total ao tema', 'Texto em branco'],
    };
    setBlueprint((bp) => ({ ...bp, essay_slots: [...bp.essay_slots, slot] }));
  };

  const updateEssaySlot = (id: string, patch: Partial<CustomEssaySlot>) => {
    setBlueprint((bp) => ({
      ...bp,
      essay_slots: bp.essay_slots.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  };

  const handleSave = async (action: 'save' | 'simulado' | 'past') => {
    if (blockingIssues.length > 0) {
      setErrorMsg(blockingIssues[0].message);
      setStep(blockingIssues[0].step);
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        name: name.trim(),
        board_name: boardName.trim() || null,
        institution: institution.trim() || null,
        role_or_course: roleOrCourse.trim() || null,
        color,
        icon,
        primary_date: primaryDate.trim() || null,
        auto_create_subjects: autoCreateSubjects,
        blueprint,
      };
      const saved = editingId
        ? await api.put<CustomExamTemplate>(`/custom-exams/templates/${editingId}`, payload)
        : await api.post<CustomExamTemplate>('/custom-exams/templates', payload);

      if (!editingId) {
        try {
          window.localStorage.removeItem(DRAFT_LS_KEY);
        } catch {
          // ignore
        }
        api.del('/custom-exams/draft').catch(() => {});
      }
      onSaved(saved, action);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao salvar o modelo personalizado.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel={editingId ? 'Editar modelo personalizado' : 'Criar modelo personalizado'}
      zIndexClass="z-[90]"
      panelClassName="w-full max-w-5xl rounded-[26px] liquid-modal p-4 sm:p-5 max-h-[93vh] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)] shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[var(--accent)]">
              Passo {step} de 6 · {STEPS[step - 1].label}
            </span>
            {draftSavedHint && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--text-tertiary)]">
                {draftSavedHint}
              </span>
            )}
            {editingId && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-semibold">
                Gera nova versão sem alterar provas antigas
              </span>
            )}
          </div>
          <h3 className="text-base sm:text-lg font-display font-bold truncate">
            {editingId ? `Editar: ${name || 'Modelo'}` : 'Criar modelo personalizado'}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar criador"
          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Saved Draft Banner */}
      {pendingDraft && (
        <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span>
            Há um rascunho salvo de <strong>{pendingDraft.name || 'modelo sem nome'}</strong>. Deseja retomar?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={restoreDraft}
              className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] font-semibold flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Retomar
            </button>
            <button
              type="button"
              onClick={discardDraft}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[var(--text-secondary)]"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      {/* Stepper */}
      <div className="flex items-center gap-1 overflow-x-auto py-3 shrink-0">
        {STEPS.map((s) => {
          const active = s.id === step;
          const hasErr = blockingIssues.some((i) => i.step === s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : hasErr
                    ? 'bg-red-500/15 text-red-400 border border-red-500/30'
                    : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="font-mono-tabular">{s.id}</span>
              {s.label}
            </button>
          );
        })}
      </div>

      {/* Main content + Live preview */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-4">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`creator-step-${step}`}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.14 }}
              className="space-y-4 pb-2"
            >
              {/* STEP 1: DADOS */}
              {step === 1 && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nome do modelo *</label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ex.: Concurso PF Agente 2027, Medicina UNESP..."
                        className="w-full h-10 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Banca</label>
                      <input
                        type="text"
                        value={boardName}
                        onChange={(e) => setBoardName(e.target.value)}
                        placeholder="Ex.: Cebraspe, FGV, FCC, Vunesp..."
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Instituição / Órgão</label>
                      <input
                        type="text"
                        value={institution}
                        onChange={(e) => setInstitution(e.target.value)}
                        placeholder="Ex.: Polícia Federal, USP, AWS..."
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Cargo ou curso</label>
                      <input
                        type="text"
                        value={roleOrCourse}
                        onChange={(e) => setRoleOrCourse(e.target.value)}
                        placeholder="Ex.: Analista, Medicina, Engenharia..."
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Data prevista da prova</label>
                      <input
                        type="date"
                        value={primaryDate}
                        onChange={(e) => setPrimaryDate(e.target.value)}
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Quantidade de dias</label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={blueprint.days_count}
                        onChange={(e) =>
                          setBlueprint((bp) => ({ ...bp, days_count: Math.max(1, Number(e.target.value) || 1) }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Duração total (min)</label>
                      <input
                        type="number"
                        min={0}
                        value={blueprint.total_duration_min}
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            total_duration_min: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  </div>

                  {/* Color & Icon */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1.5">Cor</label>
                      <div className="flex flex-wrap gap-2">
                        {CUSTOM_COLOR_OPTIONS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setColor(hex)}
                            aria-label={`Cor ${hex}`}
                            className={`w-7 h-7 rounded-full transition-transform ${
                              color === hex ? 'ring-2 ring-offset-2 ring-offset-[var(--surface-1)] ring-white scale-110' : ''
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1.5">Ícone</label>
                      <div className="flex flex-wrap gap-1.5">
                        {CUSTOM_ICON_OPTIONS.map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setIcon(k)}
                            title={CUSTOM_ICON_LABELS[k] || k}
                            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-colors ${
                              icon === k
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                                : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <CustomExamIcon icon={k} className="w-4 h-4" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Phases */}
                  <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">Fases / Dias de aplicação</span>
                      <button
                        type="button"
                        onClick={addPhase}
                        className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Fase
                      </button>
                    </div>
                    <div className="space-y-2">
                      {blueprint.phases.map((ph, idx) => (
                        <div
                          key={ph.id}
                          className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)]"
                        >
                          <input
                            type="text"
                            value={ph.name}
                            onChange={(e) =>
                              setBlueprint((bp) => ({
                                ...bp,
                                phases: bp.phases.map((p) => (p.id === ph.id ? { ...p, name: e.target.value } : p)),
                              }))
                            }
                            placeholder="Nome da fase"
                            className="col-span-5 h-8 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                          />
                          <input
                            type="number"
                            min={1}
                            value={ph.day_index}
                            onChange={(e) =>
                              setBlueprint((bp) => ({
                                ...bp,
                                phases: bp.phases.map((p) =>
                                  p.id === ph.id ? { ...p, day_index: Math.max(1, Number(e.target.value) || 1) } : p
                                ),
                              }))
                            }
                            title="Dia"
                            className="col-span-2 h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                          />
                          <input
                            type="number"
                            min={0}
                            value={ph.duration_min ?? ''}
                            placeholder="min"
                            onChange={(e) =>
                              setBlueprint((bp) => ({
                                ...bp,
                                phases: bp.phases.map((p) =>
                                  p.id === ph.id
                                    ? { ...p, duration_min: e.target.value === '' ? null : Number(e.target.value) }
                                    : p
                                ),
                              }))
                            }
                            title="Duração em minutos"
                            className="col-span-2 h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                          />
                          <input
                            type="date"
                            value={ph.date ?? ''}
                            onChange={(e) =>
                              setBlueprint((bp) => ({
                                ...bp,
                                phases: bp.phases.map((p) =>
                                  p.id === ph.id ? { ...p, date: e.target.value || null } : p
                                ),
                              }))
                            }
                            className="col-span-2 h-8 px-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[10px]"
                          />
                          <button
                            type="button"
                            disabled={blueprint.phases.length <= 1}
                            onClick={() =>
                              setBlueprint((bp) => ({
                                ...bp,
                                phases: bp.phases.filter((_, i) => i !== idx),
                              }))
                            }
                            aria-label="Remover fase"
                            className="col-span-1 flex items-center justify-center p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: SEÇÕES */}
              {step === 2 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[var(--text-secondary)]">
                      Arraste para reordenar, duplique ou marque várias para editar em lote.
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={renumberSequentially}
                        className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium"
                      >
                        Renumerar
                      </button>
                      <button
                        type="button"
                        onClick={addSection}
                        className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Seção
                      </button>
                    </div>
                  </div>

                  {/* Bulk edit bar */}
                  {selectedSectionIds.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[var(--accent)]">
                        {selectedSectionIds.length} selecionada(s)
                      </span>
                      <input
                        type="text"
                        value={bulkGroup}
                        onChange={(e) => setBulkGroup(e.target.value)}
                        placeholder="Novo grupo"
                        className="h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] w-28"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={bulkWeight}
                        onChange={(e) => setBulkWeight(e.target.value)}
                        placeholder="Peso"
                        className="h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] w-16"
                      />
                      <select
                        value={bulkQType}
                        onChange={(e) => setBulkQType(e.target.value as '' | CustomQuestionType)}
                        className="h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                      >
                        <option value="">Tipo...</option>
                        {(Object.keys(CUSTOM_QUESTION_TYPE_META) as CustomQuestionType[]).map((qt) => (
                          <option key={qt} value={qt}>
                            {CUSTOM_QUESTION_TYPE_META[qt].short}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={applyBulkEdit}
                        className="h-7 px-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold"
                      >
                        Aplicar
                      </button>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {blueprint.sections.map((sec, idx) => {
                      const checked = selectedSectionIds.includes(sec.id);
                      const matchedSubject = activeSubjectsByNorm.get(normalizeNameKey(sec.name));
                      const secTopics = blueprint.syllabus_items.filter((it) => it.section_id === sec.id);
                      const isSylOpen = expandedSyllabusSecId === sec.id;
                      return (
                        <div
                          key={sec.id}
                          draggable
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragIndex !== null) moveSection(dragIndex, idx);
                            setDragIndex(null);
                          }}
                          className="p-3 rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] space-y-2.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedSectionIds((prev) =>
                                  e.target.checked ? [...prev, sec.id] : prev.filter((x) => x !== sec.id)
                                )
                              }
                              aria-label="Selecionar seção para edição em lote"
                              className="accent-[var(--accent)]"
                            />
                            <GripVertical className="w-4 h-4 text-[var(--text-tertiary)] cursor-grab shrink-0" />
                            <input
                              type="text"
                              value={sec.name}
                              onChange={(e) => {
                                const val = e.target.value;
                                const match = activeSubjectsByNorm.get(normalizeNameKey(val));
                                updateSection(sec.id, {
                                  name: val,
                                  ...(match ? { subject_id: match.id, subject_name: match.name } : {}),
                                });
                              }}
                              placeholder="Nome da disciplina / seção *"
                              className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-semibold"
                            />
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => moveSection(idx, idx - 1)}
                                disabled={idx === 0}
                                aria-label="Mover para cima"
                                className="p-1 rounded hover:bg-[var(--surface-3)] disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveSection(idx, idx + 1)}
                                disabled={idx === blueprint.sections.length - 1}
                                aria-label="Mover para baixo"
                                className="p-1 rounded hover:bg-[var(--surface-3)] disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => duplicateSection(sec)}
                                aria-label="Duplicar seção"
                                className="p-1 rounded hover:bg-[var(--surface-3)]"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={blueprint.sections.length <= 1}
                                onClick={() => removeSection(sec.id)}
                                aria-label="Remover seção"
                                className="p-1 rounded hover:text-[var(--semantic-error)] disabled:opacity-30"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                            <input
                              type="text"
                              value={sec.group_name}
                              onChange={(e) => updateSection(sec.id, { group_name: e.target.value })}
                              placeholder="Grupo"
                              title="Grupo (ex.: Básicos, Específicos)"
                              className="col-span-2 sm:col-span-2 h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                            />
                            <select
                              value={sec.phase_id}
                              onChange={(e) => updateSection(sec.id, { phase_id: e.target.value })}
                              title="Fase"
                              className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                            >
                              {blueprint.phases.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              value={sec.start_question}
                              onChange={(e) =>
                                updateSection(sec.id, { start_question: Math.max(1, Number(e.target.value) || 1) })
                              }
                              title="Nº inicial"
                              placeholder="De"
                              className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                            />
                            <input
                              type="number"
                              min={1}
                              value={sec.question_count}
                              onChange={(e) =>
                                updateSection(sec.id, { question_count: Math.max(1, Number(e.target.value) || 1) })
                              }
                              title="Quantidade de questões"
                              placeholder="Qtd"
                              className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                            />
                            <input
                              type="number"
                              step="0.25"
                              min={0.1}
                              value={sec.weight}
                              onChange={(e) =>
                                updateSection(sec.id, { weight: Math.max(0.1, Number(e.target.value) || 1) })
                              }
                              title="Peso"
                              placeholder="Peso"
                              className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <select
                              value={sec.subject_id ?? ''}
                              onChange={(e) => {
                                const sid = e.target.value ? Number(e.target.value) : null;
                                const sub = subjects.find((x) => x.id === sid);
                                updateSection(sec.id, {
                                  subject_id: sid,
                                  subject_name: sub?.name ?? null,
                                  ...(sub?.area ? { enem_area: sub.area } : {}),
                                });
                              }}
                              className="h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)]"
                            >
                              <option value="">Vincular matéria do Timer...</option>
                              {subjects
                                .filter((s) => !s.deleted_at)
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                            </select>
                            <select
                              value={sec.enem_area ?? ''}
                              onChange={(e) =>
                                updateSection(sec.id, {
                                  enem_area: (e.target.value || null) as CustomSectionDef['enem_area'],
                                })
                              }
                              className="h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)]"
                            >
                              {ENEM_AREA_OPTIONS.map((a) => (
                                <option key={a.value} value={a.value}>
                                  {a.label}
                                </option>
                              ))}
                            </select>
                            {matchedSubject && !sec.subject_id && (
                              <span className="text-[10px] text-amber-400">
                                Já existe "{matchedSubject.name}" — será reaproveitada sem duplicar
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedSyllabusSecId(isSylOpen ? null : sec.id);
                                setNewTopicText('');
                              }}
                              className="ml-auto px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/50 flex items-center gap-1"
                            >
                              <ListChecks className="w-3 h-3" />
                              Edital ({secTopics.length})
                            </button>
                          </div>

                          {isSylOpen && (
                            <div className="p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] space-y-2">
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={newTopicText}
                                  onChange={(e) => setNewTopicText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && newTopicText.trim()) {
                                      e.preventDefault();
                                      setBlueprint((bp) => ({
                                        ...bp,
                                        syllabus_items: [
                                          ...bp.syllabus_items,
                                          { id: makeCustomId('top'), section_id: sec.id, title: newTopicText.trim() },
                                        ],
                                      }));
                                      setNewTopicText('');
                                    }
                                  }}
                                  placeholder="Adicionar tópico do edital (Enter para salvar)"
                                  className="flex-1 h-7 px-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] text-[11px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!newTopicText.trim()) return;
                                    setBlueprint((bp) => ({
                                      ...bp,
                                      syllabus_items: [
                                        ...bp.syllabus_items,
                                        { id: makeCustomId('top'), section_id: sec.id, title: newTopicText.trim() },
                                      ],
                                    }));
                                    setNewTopicText('');
                                  }}
                                  className="h-7 px-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold"
                                >
                                  Adicionar
                                </button>
                              </div>
                              {secTopics.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {secTopics.map((tp) => (
                                    <span
                                      key={tp.id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[11px]"
                                    >
                                      {tp.title}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBlueprint((bp) => ({
                                            ...bp,
                                            syllabus_items: bp.syllabus_items.filter((x) => x.id !== tp.id),
                                          }))
                                        }
                                        aria-label="Remover tópico"
                                        className="hover:text-[var(--semantic-error)]"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 3: QUESTÕES */}
              {step === 3 && (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--text-secondary)]">
                    Misture livremente os formatos de questão entre seções: múltipla escolha, certo/errado, V/F, somatória, numérica e discursiva.
                  </p>
                  {blueprint.sections.map((sec) => (
                    <div
                      key={sec.id}
                      className="p-3 rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-bold">{sec.name || 'Seção sem nome'}</div>
                        <span className="text-[11px] font-mono-tabular text-[var(--text-tertiary)]">
                          Q.{sec.start_question}–{sec.start_question + sec.question_count - 1} ({sec.question_count} q.)
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {(Object.keys(CUSTOM_QUESTION_TYPE_META) as CustomQuestionType[]).map((qt) => {
                          const active = sec.question_type === qt;
                          return (
                            <button
                              key={qt}
                              type="button"
                              onClick={() =>
                                updateSection(sec.id, {
                                  question_type: qt,
                                  ...(qt === 'vf' && !sec.vf_propositions ? { vf_propositions: 4 } : {}),
                                })
                              }
                              className={`p-2 rounded-xl border text-left transition-colors ${
                                active
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                                  : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                              }`}
                            >
                              <div className="text-[11px] font-bold">{CUSTOM_QUESTION_TYPE_META[qt].short}</div>
                              <div className="text-[10px] opacity-80 leading-tight">
                                {CUSTOM_QUESTION_TYPE_META[qt].desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      {sec.question_type === 'vf' && (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[var(--text-secondary)]">Proposições por questão:</span>
                          <input
                            type="number"
                            min={2}
                            max={10}
                            value={sec.vf_propositions ?? 4}
                            onChange={(e) =>
                              updateSection(sec.id, {
                                vf_propositions: Math.max(2, Math.min(10, Number(e.target.value) || 4)),
                              })
                            }
                            className="w-16 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)]"
                          />
                        </div>
                      )}
                      {sec.question_type === 'numeric' && (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[var(--text-secondary)]">Tolerância aceita (±):</span>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={sec.numeric_tolerance ?? 0}
                            onChange={(e) =>
                              updateSection(sec.id, { numeric_tolerance: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-20 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)]"
                          />
                        </div>
                      )}
                      {sec.question_type === 'discursive' && (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-[var(--text-secondary)]">Nota máxima total da seção:</span>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            value={sec.max_points_override ?? ''}
                            placeholder="auto"
                            onChange={(e) =>
                              updateSection(sec.id, {
                                max_points_override: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="w-24 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)]"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* STEP 4: PONTUAÇÃO */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    <span className="text-[11px] text-[var(--text-tertiary)] mr-1 self-center">Atalhos:</span>
                    <button
                      type="button"
                      onClick={() =>
                        setBlueprint((bp) => ({
                          ...bp,
                          scoring: { ...bp.scoring, points_per_correct: 1, penalty_per_wrong: 0, points_blank: 0 },
                        }))
                      }
                      className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[11px] hover:bg-[var(--surface-3)]"
                    >
                      Simples (+1 / 0)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBlueprint((bp) => ({
                          ...bp,
                          scoring: { ...bp.scoring, points_per_correct: 1, penalty_per_wrong: 1, points_blank: 0 },
                        }))
                      }
                      className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[11px] hover:bg-[var(--surface-3)]"
                    >
                      Erro anula acerto (+1 / -1)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBlueprint((bp) => ({
                          ...bp,
                          scoring: { ...bp.scoring, points_per_correct: 1, penalty_per_wrong: 0.5, points_blank: 0 },
                        }))
                      }
                      className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[11px] hover:bg-[var(--surface-3)]"
                    >
                      Meia penalidade (+1 / -0,5)
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Acerto (+)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={blueprint.scoring.points_per_correct}
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: { ...bp.scoring, points_per_correct: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Desconto erro (−)</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        value={blueprint.scoring.penalty_per_wrong}
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: { ...bp.scoring, penalty_per_wrong: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Em branco</label>
                      <input
                        type="number"
                        step="0.1"
                        value={blueprint.scoring.points_blank}
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: { ...bp.scoring, points_blank: Number(e.target.value) || 0 },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Casas decimais</label>
                      <select
                        value={blueprint.scoring.decimal_precision}
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: { ...bp.scoring, decimal_precision: Number(e.target.value) },
                          }))
                        }
                        className="w-full h-9 px-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      >
                        {[0, 1, 2, 3, 4].map((d) => (
                          <option key={d} value={d}>
                            {d} casa{d === 1 ? '' : 's'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Annulled rule */}
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1.5">Regra de questões anuladas</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(Object.keys(CUSTOM_ANNULLED_RULE_META) as CustomAnnulledRule[]).map((rule) => {
                        const active = blueprint.scoring.annulled_rule === rule;
                        return (
                          <button
                            key={rule}
                            type="button"
                            onClick={() =>
                              setBlueprint((bp) => ({ ...bp, scoring: { ...bp.scoring, annulled_rule: rule } }))
                            }
                            className={`p-2.5 rounded-xl border text-left transition-colors ${
                              active
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                                : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <div className="text-xs font-bold">{CUSTOM_ANNULLED_RULE_META[rule].label}</div>
                            <div className="text-[10px] opacity-80 mt-0.5 leading-snug">
                              {CUSTOM_ANNULLED_RULE_META[rule].desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Overall cutoffs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Nota de corte geral (máx. {stats.totalMaxScore})
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={blueprint.scoring.overall_cutoff_score ?? ''}
                        placeholder="Opcional"
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: {
                              ...bp.scoring,
                              overall_cutoff_score: e.target.value === '' ? null : Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Corte geral em % (0–100)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={blueprint.scoring.overall_cutoff_percent ?? ''}
                        placeholder="Opcional"
                        onChange={(e) =>
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: {
                              ...bp.scoring,
                              overall_cutoff_percent: e.target.value === '' ? null : Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                  </div>

                  {/* Per-section cutoffs */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Corte mínimo por seção (opcional)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {blueprint.sections.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-hairline)] text-xs"
                        >
                          <span className="truncate flex-1">{s.name || 'Seção'}</span>
                          <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">
                            /{computeSectionMaxScore(s, blueprint.scoring)}
                          </span>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            value={s.min_score ?? ''}
                            placeholder="—"
                            onChange={(e) =>
                              updateSection(s.id, {
                                min_score: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className="w-16 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs text-right"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Tie-breakers */}
                  <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      Critérios de desempate (em ordem)
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newTieBreaker}
                        onChange={(e) => setNewTieBreaker(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newTieBreaker.trim()) {
                            e.preventDefault();
                            setBlueprint((bp) => ({
                              ...bp,
                              scoring: {
                                ...bp.scoring,
                                tie_breakers: [...bp.scoring.tie_breakers, newTieBreaker.trim()],
                              },
                            }));
                            setNewTieBreaker('');
                          }
                        }}
                        placeholder="Ex.: Maior idade, Maior nota em Português..."
                        className="flex-1 h-8 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newTieBreaker.trim()) return;
                          setBlueprint((bp) => ({
                            ...bp,
                            scoring: {
                              ...bp.scoring,
                              tie_breakers: [...bp.scoring.tie_breakers, newTieBreaker.trim()],
                            },
                          }));
                          setNewTieBreaker('');
                        }}
                        className="h-8 px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold"
                      >
                        Adicionar
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {blueprint.scoring.tie_breakers.map((tb, i) => (
                        <span
                          key={`${tb}-${i}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[11px]"
                        >
                          <span className="font-mono-tabular text-[var(--accent)] font-bold">{i + 1}.</span>
                          {tb}
                          <button
                            type="button"
                            onClick={() =>
                              setBlueprint((bp) => ({
                                ...bp,
                                scoring: {
                                  ...bp.scoring,
                                  tie_breakers: bp.scoring.tie_breakers.filter((_, idx) => idx !== i),
                                },
                              }))
                            }
                            className="hover:text-[var(--semantic-error)]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 5: REDAÇÕES */}
              {step === 5 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Opcional: adicione uma ou mais redações com critérios próprios, penalidades e motivos de zero.
                    </p>
                    <button
                      type="button"
                      onClick={addEssaySlot}
                      className="px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Redação
                    </button>
                  </div>

                  {blueprint.essay_slots.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] p-6 text-center text-xs text-[var(--text-tertiary)]">
                      Esta prova não possui redação. Clique em "+ Redação" caso queira incluir.
                    </div>
                  ) : (
                    blueprint.essay_slots.map((es) => (
                      <div
                        key={es.id}
                        className="p-3.5 rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] space-y-3"
                      >
                        <div className="flex items-center gap-2">
                          <PenLine className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <input
                            type="text"
                            value={es.title}
                            onChange={(e) => updateEssaySlot(es.id, { title: e.target.value })}
                            placeholder="Título da redação"
                            className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setBlueprint((bp) => ({
                                ...bp,
                                essay_slots: bp.essay_slots.filter((x) => x.id !== es.id),
                              }))
                            }
                            aria-label="Remover redação"
                            className="p-1.5 rounded-full hover:text-[var(--semantic-error)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                          <input
                            type="text"
                            value={es.genre}
                            onChange={(e) => updateEssaySlot(es.id, { genre: e.target.value })}
                            placeholder="Gênero"
                            className="col-span-2 h-8 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                          />
                          <input
                            type="number"
                            value={es.min_lines ?? ''}
                            placeholder="Linhas mín."
                            onChange={(e) =>
                              updateEssaySlot(es.id, {
                                min_lines: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                          />
                          <input
                            type="number"
                            value={es.max_lines ?? ''}
                            placeholder="Linhas máx."
                            onChange={(e) =>
                              updateEssaySlot(es.id, {
                                max_lines: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                          />
                          <input
                            type="number"
                            step="0.5"
                            value={es.max_score}
                            placeholder="Nota máx."
                            onChange={(e) =>
                              updateEssaySlot(es.id, { max_score: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                          />
                        </div>

                        {/* Criteria */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[var(--text-secondary)]">Critérios de correção</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateEssaySlot(es.id, {
                                  criteria: [
                                    ...es.criteria,
                                    {
                                      id: makeCustomId('cr'),
                                      name: 'Novo critério',
                                      description: '',
                                      max_points: 10,
                                      levels: [0, 5, 10],
                                    },
                                  ],
                                })
                              }
                              className="text-[var(--accent)] font-semibold"
                            >
                              + Critério
                            </button>
                          </div>
                          {es.criteria.map((cr) => (
                            <div key={cr.id} className="grid grid-cols-12 gap-1.5 items-center">
                              <input
                                type="text"
                                value={cr.name}
                                onChange={(e) =>
                                  updateEssaySlot(es.id, {
                                    criteria: es.criteria.map((c) =>
                                      c.id === cr.id ? { ...c, name: e.target.value } : c
                                    ),
                                  })
                                }
                                placeholder="Nome"
                                className="col-span-5 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                              />
                              <input
                                type="number"
                                step="0.5"
                                value={cr.max_points}
                                onChange={(e) =>
                                  updateEssaySlot(es.id, {
                                    criteria: es.criteria.map((c) =>
                                      c.id === cr.id ? { ...c, max_points: Math.max(0, Number(e.target.value) || 0) } : c
                                    ),
                                  })
                                }
                                title="Nota máxima do critério"
                                className="col-span-2 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                              />
                              <input
                                type="text"
                                value={cr.levels.join(', ')}
                                onChange={(e) => {
                                  const levels = e.target.value
                                    .split(',')
                                    .map((x) => Number(x.trim()))
                                    .filter((n) => Number.isFinite(n));
                                  updateEssaySlot(es.id, {
                                    criteria: es.criteria.map((c) => (c.id === cr.id ? { ...c, levels } : c)),
                                  });
                                }}
                                placeholder="Níveis: 0, 5, 10"
                                title="Níveis separados por vírgula"
                                className="col-span-4 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateEssaySlot(es.id, {
                                    criteria: es.criteria.filter((c) => c.id !== cr.id),
                                  })
                                }
                                className="col-span-1 flex justify-center text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        {/* Zero reasons */}
                        <div>
                          <label className="block text-[10px] text-[var(--text-tertiary)] mb-1">
                            Motivos de zero (separados por vírgula)
                          </label>
                          <input
                            type="text"
                            value={es.zero_reasons.join(', ')}
                            onChange={(e) =>
                              updateEssaySlot(es.id, {
                                zero_reasons: e.target.value
                                  .split(',')
                                  .map((x) => x.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="w-full h-7 px-2.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px]"
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* STEP 6: REVISÃO */}
              {step === 6 && (
                <div className="space-y-3.5">
                  <div className="p-3.5 rounded-2xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">Validação da estrutura</span>
                      {blockingIssues.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-success)]">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Pronto para salvar
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-400">
                          <AlertTriangle className="w-3.5 h-3.5" /> {blockingIssues.length} pendência(s)
                        </span>
                      )}
                    </div>
                    {issues.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {issues.map((iss, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setStep(iss.step)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[11px] flex items-center justify-between gap-2 ${
                              iss.level === 'error'
                                ? 'bg-red-500/12 text-red-300'
                                : 'bg-amber-500/12 text-amber-300'
                            }`}
                          >
                            <span>{iss.message}</span>
                            <span className="underline shrink-0">Passo {iss.step}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {warningIssues.length === 0 && blockingIssues.length === 0 && (
                      <p className="text-[11px] text-[var(--text-tertiary)]">
                        Nenhuma sobreposição, corte inválido ou inconsistência detectada.
                      </p>
                    )}
                  </div>

                  <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-[var(--surface-2)]/50 border border-[var(--border-hairline)] text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCreateSubjects}
                      onChange={(e) => setAutoCreateSubjects(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>Criar automaticamente matérias ainda inexistentes no Timer (sem duplicar nomes)</span>
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={saving || blockingIssues.length > 0}
                      onClick={() => handleSave('save')}
                      className="h-10 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Salvando...' : 'Salvar modelo'}
                    </button>
                    <button
                      type="button"
                      disabled={saving || blockingIssues.length > 0}
                      onClick={() => handleSave('simulado')}
                      className="h-10 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                    >
                      Começar simulado agora
                    </button>
                    <button
                      type="button"
                      disabled={saving || blockingIssues.length > 0}
                      onClick={() => handleSave('past')}
                      className="h-10 rounded-full border border-[var(--accent)]/60 text-[var(--accent)] hover:bg-[var(--accent-soft)] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
                    >
                      Registrar prova antiga
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Live Preview sidebar */}
        <aside className="lg:w-72 shrink-0 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50 p-3.5 space-y-3 overflow-y-auto hidden lg:block">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
            Prévia ao vivo
          </div>
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-hairline)] p-3 flex items-center gap-2.5">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: color }}
            >
              <CustomExamIcon icon={icon} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{name || 'Nome do modelo'}</div>
              <div className="text-[10px] text-[var(--text-tertiary)] truncate">
                {[boardName, institution].filter(Boolean).join(' · ') || 'Personalizado'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="p-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              <div className="text-sm font-mono-tabular font-bold">{stats.totalQuestions}</div>
              <div className="text-[10px] text-[var(--text-tertiary)]">Questões</div>
            </div>
            <div className="p-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              <div className="text-sm font-mono-tabular font-bold">{roundScore(stats.totalMaxScore, 2)}</div>
              <div className="text-[10px] text-[var(--text-tertiary)]">Nota máxima</div>
            </div>
            <div className="p-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              <div className="text-sm font-mono-tabular font-bold">{stats.phaseCount}</div>
              <div className="text-[10px] text-[var(--text-tertiary)]">Fases</div>
            </div>
            <div className="p-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)]">
              <div className="text-sm font-mono-tabular font-bold">
                {stats.totalDurationMin > 0 ? `${Math.round(stats.totalDurationMin)}m` : 'Livre'}
              </div>
              <div className="text-[10px] text-[var(--text-tertiary)]">Duração</div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--text-tertiary)] uppercase">
              <Layers className="w-3 h-3" /> Seções ({blueprint.sections.length})
            </div>
            {blueprint.sections.map((s) => (
              <div
                key={s.id}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="truncate">{s.name || 'Sem nome'}</span>
                <span className="font-mono-tabular text-[10px] text-[var(--text-tertiary)] shrink-0">
                  {s.question_count}q · {CUSTOM_QUESTION_TYPE_META[s.question_type].short}
                </span>
              </div>
            ))}
          </div>

          <div className="text-[10px] text-[var(--text-tertiary)] pt-2 border-t border-[var(--border-hairline)]">
            Acerto: <strong className="text-[var(--text-primary)]">+{blueprint.scoring.points_per_correct}</strong> ·
            Erro: <strong className="text-[var(--text-primary)]">−{blueprint.scoring.penalty_per_wrong}</strong> ·
            Branco: <strong className="text-[var(--text-primary)]">{blueprint.scoring.points_blank}</strong>
          </div>
        </aside>
      </div>

      {errorMsg && (
        <div className="mt-2 px-3 py-2 rounded-xl bg-red-500/12 border border-red-500/30 text-xs text-red-300 shrink-0">
          {errorMsg}
        </div>
      )}

      {/* Footer nav */}
      <div className="flex items-center justify-between gap-2 pt-3 mt-2 border-t border-[var(--border-hairline)] shrink-0">
        <button
          type="button"
          onClick={() => (step === 1 ? onClose() : setStep((s) => Math.max(1, s - 1)))}
          className="h-9 px-3.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          {step === 1 ? 'Cancelar' : 'Voltar'}
        </button>
        {step < 6 && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(6, s + 1))}
            className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1"
          >
            Próximo
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </SpringModal>
  );
}
export default CustomExamCreatorModal;
