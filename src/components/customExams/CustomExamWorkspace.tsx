import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';
import {
  CUSTOM_QUESTION_TYPE_META,
  type CustomExamBlueprint,
  type CustomSectionDef,
} from '../../shared/customExam';
import {
  getAnswerKey,
  getSectionUnits,
  type CustomAnswersMap,
  type CustomConfidence,
  type CustomEssayGradeData,
  type CustomOfficialMap,
  type CustomQuickSectionEntry,
  type CustomScoreResult,
  type OfficialKeyDiffItem,
} from '../../shared/customScoring';
import { CustomExamIcon } from './CustomExamIcon';
import { CustomPrintableSheet } from './CustomPrintableSheet';
import { CustomEssaysPanel } from './CustomEssaysPanel';
import { CustomResultsPanel, type CustomAttemptSummary } from './CustomResultsPanel';
import { NoiseTriggerButton } from '../NoiseTriggerButton';

interface ExamFileRow {
  id: number;
  kind: string;
  original_name: string;
  mime: string;
  size: number;
  created_at: number;
}

interface SyllabusProgressRow {
  topic_id: string;
  studied: number;
  reviewed: number;
  notes?: string | null;
}

interface CustomExamWorkspacePayload {
  exam: {
    id: number;
    session_id: number;
    session_kind: string;
    name: string;
    date: string;
    status: 'scheduled' | 'in_progress' | 'done';
    color: string;
    exam_edition: string | null;
    notes: string;
    duration_sec: number;
    target_duration_sec: number | null;
    custom_template_id: number | null;
    custom_template_version: number;
    custom_phase_key: string | null;
  };
  template_meta: {
    id: number;
    name: string;
    board_name: string | null;
    institution: string | null;
    role_or_course: string | null;
    color: string;
    icon: string;
    current_version: number;
    primary_date: string | null;
  } | null;
  blueprint: CustomExamBlueprint;
  mode: 'sheet' | 'quick';
  official_stage: 'prelim' | 'final';
  answers: CustomAnswersMap;
  quick_sections: Record<string, CustomQuickSectionEntry>;
  prelim_key: CustomOfficialMap;
  final_key: CustomOfficialMap;
  section_times_sec: Record<string, number>;
  goals: Record<string, number | null>;
  essays: Record<string, CustomEssayGradeData & { essay_id?: number; text?: string | null; status?: string }>;
  files: ExamFileRow[];
  syllabus_progress: SyllabusProgressRow[];
  existing_errors: Array<{ id: number; custom_section_id: string | null; question_number: number | null }>;
  score: CustomScoreResult;
  prelim_score: CustomScoreResult | null;
  key_diff: OfficialKeyDiffItem[];
  attempts: CustomAttemptSummary[];
}

type WorkspaceTab = 'responder' | 'gabarito' | 'redacoes' | 'resultado' | 'edital' | 'anexos';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function getChoiceButtons(type: CustomSectionDef['question_type']): string[] | null {
  if (type === 'mc4') return ['A', 'B', 'C', 'D'];
  if (type === 'mc5') return ['A', 'B', 'C', 'D', 'E'];
  if (type === 'ce') return ['C', 'E'];
  return null;
}

export interface CustomExamWorkspaceProps {
  examId: number;
  onBack: () => void;
  onDataChanged?: () => void;
}

export function CustomExamWorkspace({ examId, onBack, onDataChanged }: CustomExamWorkspaceProps) {
  const { pushToast } = useAppStore();
  const [data, setData] = useState<CustomExamWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<WorkspaceTab>('responder');
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  // Editable local state
  const [mode, setMode] = useState<'sheet' | 'quick'>('sheet');
  const [answers, setAnswers] = useState<CustomAnswersMap>({});
  const [quickSections, setQuickSections] = useState<Record<string, CustomQuickSectionEntry>>({});
  const [officialStage, setOfficialStage] = useState<'prelim' | 'final'>('prelim');
  const [prelimKey, setPrelimKey] = useState<CustomOfficialMap>({});
  const [finalKey, setFinalKey] = useState<CustomOfficialMap>({});
  const [sectionTimes, setSectionTimes] = useState<Record<string, number>>({});
  const [totalSec, setTotalSec] = useState(0);
  const [status, setStatus] = useState<'scheduled' | 'in_progress' | 'done'>('scheduled');

  // Exam mode (fullscreen + live timers)
  const [examModeOpen, setExamModeOpen] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string>('');
  const [printOpen, setPrintOpen] = useState(false);
  const [pushingErrors, setPushingErrors] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [syncingCal, setSyncingCal] = useState(false);

  const autosaveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);

  const applyPayload = useCallback((p: CustomExamWorkspacePayload) => {
    setData(p);
    setMode(p.mode);
    setAnswers(p.answers || {});
    setQuickSections(p.quick_sections || {});
    setOfficialStage(p.official_stage || 'prelim');
    setPrelimKey(p.prelim_key || {});
    setFinalKey(p.final_key || {});
    setSectionTimes(p.section_times_sec || {});
    setTotalSec(p.exam.duration_sec || 0);
    setStatus(p.exam.status || 'scheduled');
    if (p.blueprint.sections.length > 0) {
      setActiveSectionId((cur) =>
        cur && p.blueprint.sections.some((s) => s.id === cur) ? cur : p.blueprint.sections[0].id
      );
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const p = await api.get<CustomExamWorkspacePayload>(`/custom-exams/exams/${examId}`);
      applyPayload(p);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Erro ao carregar prova personalizada.',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [examId, applyPayload, pushToast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const persistState = useCallback(
    async (overrides?: Partial<{
      mode: 'sheet' | 'quick';
      answers: CustomAnswersMap;
      quick_sections: Record<string, CustomQuickSectionEntry>;
      official_stage: 'prelim' | 'final';
      prelim_key: CustomOfficialMap;
      final_key: CustomOfficialMap;
      section_times_sec: Record<string, number>;
      duration_sec: number;
      status: 'scheduled' | 'in_progress' | 'done';
      goals: Record<string, number | null>;
    }>) => {
      setSaving(true);
      try {
        const updated = await api.put<CustomExamWorkspacePayload>(
          `/custom-exams/exams/${examId}/state`,
          {
            mode: overrides?.mode ?? mode,
            answers: overrides?.answers ?? answers,
            quick_sections: overrides?.quick_sections ?? quickSections,
            official_stage: overrides?.official_stage ?? officialStage,
            prelim_key: overrides?.prelim_key ?? prelimKey,
            final_key: overrides?.final_key ?? finalKey,
            section_times_sec: overrides?.section_times_sec ?? sectionTimes,
            duration_sec: overrides?.duration_sec ?? totalSec,
            status: overrides?.status ?? status,
            goals: overrides?.goals,
          }
        );
        setData(updated);
        dirtyRef.current = false;
        setLastSavedAt(Date.now());
        onDataChanged?.();
      } catch (err) {
        pushToast({
          message: err instanceof Error ? err.message : 'Falha ao salvar progresso.',
          tone: 'error',
        });
      } finally {
        setSaving(false);
      }
    },
    [examId, mode, answers, quickSections, officialStage, prelimKey, finalKey, sectionTimes, totalSec, status, onDataChanged, pushToast]
  );

  const scheduleAutosave = useCallback(() => {
    dirtyRef.current = true;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => {
      if (dirtyRef.current) {
        void persistState();
      }
    }, 900);
  }, [persistState]);

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  // Live exam timer (total + active section)
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTotalSec((s) => s + 1);
      if (activeSectionId) {
        setSectionTimes((prev) => ({ ...prev, [activeSectionId]: (prev[activeSectionId] ?? 0) + 1 }));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, activeSectionId]);

  const updateAnswer = (key: string, patch: Partial<CustomAnswersMap[string]>) => {
    setAnswers((prev) => {
      const next = { ...prev, [key]: { ...(prev[key] ?? {}), ...patch } };
      return next;
    });
    scheduleAutosave();
  };

  const updateQuick = (secId: string, patch: Partial<CustomQuickSectionEntry>) => {
    setQuickSections((prev) => {
      const cur = prev[secId] ?? { correct: 0, wrong: 0, blank: 0, annulled: 0, time_sec: 0 };
      return { ...prev, [secId]: { ...cur, ...patch } };
    });
    scheduleAutosave();
  };

  const updateOfficial = (stage: 'prelim' | 'final', key: string, patch: { answer?: string; annulled?: boolean }) => {
    if (stage === 'prelim') {
      setPrelimKey((prev) => ({ ...prev, [key]: { ...(prev[key] ?? {}), ...patch } }));
    } else {
      setFinalKey((prev) => ({ ...prev, [key]: { ...(prev[key] ?? {}), ...patch } }));
    }
    scheduleAutosave();
  };

  const handleCopyPrelimToFinal = async () => {
    const copy = { ...prelimKey };
    setFinalKey(copy);
    setOfficialStage('final');
    await persistState({ final_key: copy, official_stage: 'final' });
    pushToast({ message: 'Preliminar copiado para Definitivo. Edite apenas os itens alterados!', tone: 'info' });
  };

  const handleToggleFinish = async () => {
    const nextStatus = status === 'done' ? 'in_progress' : 'done';
    setStatus(nextStatus);
    if (nextStatus === 'done') setTimerRunning(false);
    await persistState({ status: nextStatus });
    pushToast({
      message: nextStatus === 'done' ? 'Prova concluída e contabilizada!' : 'Prova reaberta para edição.',
      tone: 'success',
    });
  };

  const handlePushAllWrong = async () => {
    if (!data) return;
    const items: Array<{ section_id: string; question_number: number; topic_id?: string | null; reason: string }> = [];
    for (const sec of data.blueprint.sections) {
      const activeKey = officialStage === 'final' && Object.keys(finalKey).length > 0 ? finalKey : prelimKey;
      for (let i = 0; i < sec.question_count; i++) {
        const qNum = sec.start_question + i;
        const k = getAnswerKey(sec.id, qNum);
        const entry = answers[k];
        const off = activeKey[k];
        const isWrong =
          entry?.status === 'wrong' ||
          (!entry?.status &&
            off?.answer &&
            !off?.annulled &&
            entry?.choice &&
            entry.choice.trim().toUpperCase() !== off.answer.trim().toUpperCase());
        const isUncertain = entry?.confidence === 'duvida' || entry?.confidence === 'chute';
        if (isWrong || isUncertain) {
          items.push({
            section_id: sec.id,
            question_number: qNum,
            topic_id: entry?.topic_id ?? null,
            reason: isWrong ? 'lacuna' : 'duvida',
          });
        }
      }
    }
    if (items.length === 0) {
      pushToast({
        message: 'Marque respostas e gabarito (ou dúvidas/chutes) na folha para enviar à Central de Erros.',
        tone: 'info',
      });
      return;
    }
    setPushingErrors(true);
    try {
      const res = await api.post<{ inserted: number; skipped: number }>(
        `/custom-exams/exams/${examId}/push-errors`,
        { items }
      );
      pushToast({
        message: `${res.inserted} erro(s) enviado(s) para a Central${res.skipped > 0 ? ` (${res.skipped} já existiam)` : ''}.`,
        tone: 'success',
      });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Erro ao enviar questões.',
        tone: 'error',
      });
    } finally {
      setPushingErrors(false);
    }
  };

  const handleToggleSyllabus = async (topicId: string, field: 'studied' | 'reviewed', value: boolean) => {
    if (!data?.exam.custom_template_id) return;
    try {
      await api.put(`/custom-exams/templates/${data.exam.custom_template_id}/syllabus/${topicId}`, {
        [field]: value,
      });
      setData((prev) => {
        if (!prev) return prev;
        const exists = prev.syllabus_progress.some((p) => p.topic_id === topicId);
        const nextList = exists
          ? prev.syllabus_progress.map((p) =>
              p.topic_id === topicId ? { ...p, [field]: value ? 1 : 0 } : p
            )
          : [...prev.syllabus_progress, { topic_id: topicId, studied: field === 'studied' ? 1 : 0, reviewed: field === 'reviewed' ? 1 : 0 }];
        return { ...prev, syllabus_progress: nextList };
      });
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Falha ao atualizar edital.', tone: 'error' });
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>, kind: string) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      Array.from(fileList).forEach((f) => fd.append('files', f));
      await api.upload(`/exams/${examId}/files`, fd);
      pushToast({ message: 'Anexo enviado!', tone: 'success' });
      await loadWorkspace();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao enviar anexo.', tone: 'error' });
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleDeleteAttachment = async (fileId: number) => {
    try {
      await api.del(`/exams/${examId}/files/${fileId}`);
      pushToast({ message: 'Anexo removido.', tone: 'success' });
      await loadWorkspace();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao remover anexo.', tone: 'error' });
    }
  };

  const handleSyncCalendar = async () => {
    if (!data?.exam.custom_template_id) return;
    setSyncingCal(true);
    try {
      const res = await api.post<{ created_events: number; created_dday: boolean }>(
        `/custom-exams/templates/${data.exam.custom_template_id}/sync-calendar`
      );
      if (res.created_events === 0 && !res.created_dday) {
        pushToast({ message: 'Nenhuma data nova para sincronizar (configure datas no modelo).', tone: 'info' });
      } else {
        pushToast({
          message: `Sincronizado! ${res.created_events} evento(s) no Calendário${res.created_dday ? ' e contagem regressiva criada' : ''}.`,
          tone: 'success',
        });
      }
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : 'Erro ao sincronizar datas.', tone: 'error' });
    } finally {
      setSyncingCal(false);
    }
  };

  const topicsBySection = useMemo(() => {
    const map = new Map<string, CustomExamBlueprint['syllabus_items']>();
    if (!data) return map;
    for (const item of data.blueprint.syllabus_items) {
      const list = map.get(item.section_id) ?? [];
      list.push(item);
      map.set(item.section_id, list);
    }
    return map;
  }, [data]);

  const progressMap = useMemo(() => {
    const map = new Map<string, SyllabusProgressRow>();
    if (!data) return map;
    for (const p of data.syllabus_progress) map.set(p.topic_id, p);
    return map;
  }, [data]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-14 rounded-2xl bg-[var(--surface-2)]/70 animate-pulse" />
        <div className="h-64 rounded-2xl bg-[var(--surface-2)]/60 animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 rounded-2xl border border-[var(--border-hairline)] text-center space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">Não foi possível carregar esta prova.</p>
        <button type="button" onClick={onBack} className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-semibold">
          Voltar
        </button>
      </div>
    );
  }

  const activeOfficialMap = officialStage === 'final' ? finalKey : prelimKey;
  const activeSection = data.blueprint.sections.find((s) => s.id === activeSectionId) ?? data.blueprint.sections[0];
  const targetRemaining = data.exam.target_duration_sec ? data.exam.target_duration_sec - totalSec : null;

  const renderSectionSheet = (sec: CustomSectionDef) => {
    const options = getChoiceButtons(sec.question_type);
    const secTopics = topicsBySection.get(sec.id) ?? [];
    const typeMeta = CUSTOM_QUESTION_TYPE_META[sec.question_type];

    return (
      <div key={sec.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div>
            <h4 className="text-sm font-display font-bold">{sec.name}</h4>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              {sec.group_name} · {typeMeta.label} · {sec.question_count} item(ns) · peso {sec.weight}
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-[var(--text-secondary)] flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {formatClock(sectionTimes[sec.id] ?? 0)}
          </span>
        </div>

        <div className="space-y-1.5">
          {Array.from({ length: sec.question_count }, (_, idx) => {
            const qNum = sec.start_question + idx;
            if (sec.question_type === 'vf') {
              const propsCount = Math.max(2, sec.vf_propositions || 4);
              return (
                <div key={qNum} className="p-2 rounded-xl bg-[var(--surface-2)]/50 space-y-1.5">
                  <div className="text-xs font-bold font-mono-tabular">Q{String(qNum).padStart(2, '0')}</div>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: propsCount }, (__, pIdx) => {
                      const k = getAnswerKey(sec.id, qNum, pIdx);
                      const choice = answers[k]?.choice ?? '';
                      return (
                        <div key={pIdx} className="flex items-center gap-1 text-[11px]">
                          <span className="text-[var(--text-tertiary)]">({pIdx + 1})</span>
                          {['V', 'F'].map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => updateAnswer(k, { choice: choice === opt ? '' : opt })}
                              className={`w-6 h-6 rounded-full text-[10px] font-bold border transition-colors ${
                                choice === opt
                                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'bg-[var(--surface-1)] border-[var(--border-hairline)]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const k = getAnswerKey(sec.id, qNum);
            const entry = answers[k] ?? {};
            const conf = entry.confidence;

            return (
              <div
                key={qNum}
                className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)]/40 hover:bg-[var(--surface-2)]/70 transition-colors"
              >
                <span className="w-8 font-mono-tabular text-xs font-bold text-[var(--text-secondary)] shrink-0">
                  {String(qNum).padStart(2, '0')}
                </span>

                {options ? (
                  <div className="flex items-center gap-1">
                    {options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => updateAnswer(k, { choice: entry.choice === opt ? '' : opt })}
                        className={`w-7 h-7 rounded-full text-xs font-bold border transition-colors ${
                          entry.choice === opt
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--surface-1)] border-[var(--border-hairline)] hover:border-[var(--accent)]/60'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                ) : sec.question_type === 'discursive' ? (
                  <input
                    type="number"
                    step="0.25"
                    min={0}
                    placeholder="Pts"
                    value={entry.discursive_points ?? ''}
                    onChange={(e) =>
                      updateAnswer(k, {
                        discursive_points: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-24 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                  />
                ) : (
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder={sec.question_type === 'sum' ? 'Soma (ex.: 13)' : 'Valor'}
                    value={entry.choice ?? ''}
                    onChange={(e) => updateAnswer(k, { choice: e.target.value })}
                    className="w-28 h-7 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                  />
                )}

                {/* Confidence chips */}
                <div className="flex items-center gap-1 ml-auto">
                  {([
                    ['certeza', 'Cert.'],
                    ['duvida', 'Dúv.'],
                    ['chute', 'Chute'],
                  ] as Array<[CustomConfidence, string]>).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateAnswer(k, { confidence: conf === val ? undefined : val })}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                        conf === val
                          ? val === 'certeza'
                            ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-500'
                            : val === 'duvida'
                              ? 'bg-amber-500/15 border-amber-500/60 text-amber-500'
                              : 'bg-rose-500/15 border-rose-500/60 text-rose-500'
                          : 'border-transparent text-[var(--text-tertiary)] hover:bg-[var(--surface-1)]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}

                  {secTopics.length > 0 && (
                    <select
                      value={entry.topic_id ?? ''}
                      onChange={(e) => updateAnswer(k, { topic_id: e.target.value || null })}
                      aria-label="Tópico do edital"
                      className="h-6 max-w-[130px] px-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[10px]"
                    >
                      <option value="">Tópico...</option>
                      {secTopics.map((tp) => (
                        <option key={tp.id} value={tp.id}>
                          {tp.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-9 w-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center shrink-0"
            aria-label="Voltar"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm"
            style={{ backgroundColor: data.exam.color }}
          >
            <CustomExamIcon icon={data.template_meta?.icon || 'graduation-cap'} className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-display font-bold truncate">{data.exam.name}</h2>
              <span className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[10px] font-semibold">
                v{data.exam.custom_template_version}
              </span>
              {saving ? (
                <span className="text-[10px] text-[var(--text-tertiary)]">Salvando...</span>
              ) : lastSavedAt ? (
                <span className="text-[10px] text-[var(--semantic-success)] inline-flex items-center gap-0.5">
                  <Check className="w-3 h-3" /> Salvo
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-[var(--text-tertiary)] truncate">
              {[data.template_meta?.board_name, data.template_meta?.institution, data.exam.date]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <NoiseTriggerButton />
          <button
            type="button"
            onClick={() => {
              setExamModeOpen(true);
              setTimerRunning(true);
              if (status === 'scheduled') setStatus('in_progress');
            }}
            className="h-8 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Modo Prova
          </button>
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="h-8 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir
          </button>
          {data.exam.custom_template_id && (
            <button
              type="button"
              disabled={syncingCal}
              onClick={handleSyncCalendar}
              title="Sincronizar datas no Calendário e Contagem"
              className="h-8 px-2.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium flex items-center gap-1"
            >
              <Calendar className="w-3.5 h-3.5" />
              Datas
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleFinish}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
              status === 'done'
                ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] border border-[var(--semantic-success)]/40'
                : 'bg-[var(--accent)] text-[var(--accent-fg)]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {status === 'done' ? 'Concluída' : 'Concluir'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {([
          ['responder', 'Responder'],
          ['gabarito', `Gabarito${data.key_diff.length > 0 ? ` (${data.key_diff.length})` : ''}`],
          ['redacoes', `Redações (${data.blueprint.essay_slots.length})`],
          ['resultado', `Resultado (${data.score.percent}%)`],
          ['edital', `Edital (${data.blueprint.syllabus_items.length})`],
          ['anexos', `Anexos (${data.files.length})`],
        ] as Array<[WorkspaceTab, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`h-9 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
              tab === id
                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: RESPONDER */}
      {tab === 'responder' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-full p-0.5 bg-[var(--surface-2)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => {
                  setMode('sheet');
                  scheduleAutosave();
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  mode === 'sheet' ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
                }`}
              >
                Folha de respostas
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('quick');
                  scheduleAutosave();
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  mode === 'quick' ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
                }`}
              >
                Lançamento rápido
              </button>
            </div>
            <button
              type="button"
              onClick={() => persistState()}
              className="h-8 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar agora
            </button>
          </div>

          {mode === 'quick' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.blueprint.sections.map((sec) => {
                const q = quickSections[sec.id] ?? { correct: 0, wrong: 0, blank: 0, annulled: 0, time_sec: 0 };
                const units = getSectionUnits(sec);
                return (
                  <div key={sec.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-display font-bold">{sec.name}</h4>
                        <p className="text-[11px] text-[var(--text-tertiary)]">
                          {units} itens · peso {sec.weight}
                        </p>
                      </div>
                      <span className="text-xs font-mono-tabular font-semibold text-[var(--accent)]">
                        {data.score.sections.find((s) => s.section_id === sec.id)?.obtained ?? 0}/
                        {data.score.sections.find((s) => s.section_id === sec.id)?.max ?? 0}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-xs">
                      {([
                        ['correct', 'Certas'],
                        ['wrong', 'Erradas'],
                        ['blank', 'Branco'],
                        ['annulled', 'Anul.'],
                      ] as Array<[keyof CustomQuickSectionEntry, string]>).map(([field, lbl]) => (
                        <label key={field} className="block">
                          <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">{lbl}</span>
                          <input
                            type="number"
                            min={0}
                            max={units}
                            value={Number(q[field] ?? 0)}
                            onChange={(e) => updateQuick(sec.id, { [field]: Math.max(0, Number(e.target.value) || 0) })}
                            className="mt-0.5 w-full h-8 px-2 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] font-mono-tabular"
                          />
                        </label>
                      ))}
                    </div>
                    {sec.question_type === 'discursive' && (
                      <label className="block text-xs">
                        <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">Nota direta (discursiva)</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          value={q.score_override ?? ''}
                          onChange={(e) =>
                            updateQuick(sec.id, {
                              score_override: e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className="mt-0.5 w-full h-8 px-2 rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] font-mono-tabular"
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">{data.blueprint.sections.map((sec) => renderSectionSheet(sec))}</div>
          )}
        </div>
      )}

      {/* TAB: GABARITO */}
      {tab === 'gabarito' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-3">
            <div className="inline-flex rounded-full p-0.5 bg-[var(--surface-2)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => {
                  setOfficialStage('prelim');
                  scheduleAutosave();
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  officialStage === 'prelim' ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
                }`}
              >
                Preliminar
              </button>
              <button
                type="button"
                onClick={() => {
                  setOfficialStage('final');
                  scheduleAutosave();
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  officialStage === 'final' ? 'bg-[var(--surface-1)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
                }`}
              >
                Definitivo
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPrelimToFinal}
                className="h-8 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold"
              >
                Copiar Prelim. → Definitivo
              </button>
              <button
                type="button"
                onClick={() => persistState()}
                className="h-8 px-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Recalcular nota
              </button>
            </div>
          </div>

          {data.key_diff.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
              <div className="text-xs font-bold text-amber-500">
                Diferenças entre Preliminar e Definitivo ({data.key_diff.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.key_diff.map((d) => (
                  <span
                    key={d.key}
                    className="px-2 py-0.5 rounded-full bg-[var(--surface-1)] text-[11px] font-mono-tabular"
                  >
                    Q{d.key.split(':').slice(1).join('.')}:{' '}
                    {d.change === 'annulled'
                      ? `${d.prelim_answer || '—'} → ANULADA`
                      : d.change === 'unannulled'
                        ? `ANULADA → ${d.final_answer || '—'}`
                        : `${d.prelim_answer} → ${d.final_answer}`}
                  </span>
                ))}
              </div>
            </div>
          )}

          {data.blueprint.sections.map((sec) => {
            const options = getChoiceButtons(sec.question_type);
            return (
              <div key={sec.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-2.5">
                <h4 className="text-sm font-display font-bold">{sec.name}</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {Array.from({ length: sec.question_count }, (_, idx) => {
                    const qNum = sec.start_question + idx;
                    const k = getAnswerKey(sec.id, qNum);
                    const off = activeOfficialMap[k] ?? {};
                    return (
                      <div key={k} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)]/50">
                        <span className="w-7 text-xs font-mono-tabular font-bold shrink-0">
                          {String(qNum).padStart(2, '0')}
                        </span>
                        {options ? (
                          <div className="flex items-center gap-1">
                            {options.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                disabled={Boolean(off.annulled)}
                                onClick={() => updateOfficial(officialStage, k, { answer: off.answer === opt ? '' : opt })}
                                className={`w-6 h-6 rounded-full text-[10px] font-bold border disabled:opacity-35 ${
                                  off.answer === opt && !off.annulled
                                    ? 'bg-emerald-500 border-emerald-500 text-white'
                                    : 'bg-[var(--surface-1)] border-[var(--border-hairline)]'
                                }`}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <input
                            type="text"
                            disabled={Boolean(off.annulled)}
                            placeholder="Resp."
                            value={off.answer ?? ''}
                            onChange={(e) => updateOfficial(officialStage, k, { answer: e.target.value })}
                            className="w-20 h-6 px-1.5 rounded bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[11px] font-mono-tabular"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => updateOfficial(officialStage, k, { annulled: !off.annulled })}
                          className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            off.annulled
                              ? 'bg-rose-500/20 border-rose-500/60 text-rose-500'
                              : 'border-transparent text-[var(--text-tertiary)] hover:bg-[var(--surface-1)]'
                          }`}
                        >
                          Anul.
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB: REDAÇÕES */}
      {tab === 'redacoes' && (
        <CustomEssaysPanel
          examId={examId}
          slots={data.blueprint.essay_slots}
          essays={data.essays}
          onUpdated={(updated) => {
            setData(updated as CustomExamWorkspacePayload);
            onDataChanged?.();
          }}
        />
      )}

      {/* TAB: RESULTADO */}
      {tab === 'resultado' && (
        <CustomResultsPanel
          examId={examId}
          blueprint={data.blueprint}
          score={data.score}
          prelimScore={data.prelim_score}
          goals={data.goals}
          attempts={data.attempts}
          onSaveGoals={async (nextGoals) => {
            await persistState({ goals: nextGoals });
          }}
          onPushAllWrongToErrors={handlePushAllWrong}
          pushingErrors={pushingErrors}
        />
      )}

      {/* TAB: EDITAL */}
      {tab === 'edital' && (
        <div className="space-y-3">
          {data.blueprint.syllabus_items.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-6 text-center text-xs text-[var(--text-tertiary)]">
              Nenhum tópico de edital cadastrado neste modelo. Edite o modelo para adicionar tópicos.
            </div>
          ) : (
            data.blueprint.sections.map((sec) => {
              const items = topicsBySection.get(sec.id) ?? [];
              if (items.length === 0) return null;
              const studiedCnt = items.filter((it) => progressMap.get(it.id)?.studied === 1).length;
              const pct = Math.round((studiedCnt / items.length) * 100);
              return (
                <div key={sec.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-display font-bold">{sec.name}</h4>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                      {studiedCnt}/{items.length} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
                    <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="space-y-1.5">
                    {items.map((it) => {
                      const pr = progressMap.get(it.id);
                      const studied = pr?.studied === 1;
                      const reviewed = pr?.reviewed === 1;
                      return (
                        <div key={it.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-[var(--surface-2)]/50 text-xs">
                          <span className="flex-1 min-w-0 truncate">{it.title}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleSyllabus(it.id, 'studied', !studied)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border ${
                              studied
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                                : 'border-[var(--border-hairline)] text-[var(--text-tertiary)]'
                            }`}
                          >
                            {studied ? 'Estudado' : 'Estudar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSyllabus(it.id, 'reviewed', !reviewed)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border ${
                              reviewed
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-500'
                                : 'border-[var(--border-hairline)] text-[var(--text-tertiary)]'
                            }`}
                          >
                            {reviewed ? 'Revisado' : 'Revisar'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB: ANEXOS */}
      {tab === 'anexos' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-display font-bold">Anexos da prova (PDF ou imagem)</h4>
            <div className="flex items-center gap-2">
              {([
                ['prova', 'Anexar caderno'],
                ['gabarito', 'Anexar gabarito'],
              ] as const).map(([kind, lbl]) => (
                <label
                  key={kind}
                  className="h-8 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingFile ? 'Enviando...' : lbl}
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    className="hidden"
                    disabled={uploadingFile}
                    onChange={(e) => handleUploadAttachment(e, kind)}
                  />
                </label>
              ))}
            </div>
          </div>

          {data.files.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] py-4 text-center">
              Nenhum arquivo anexado ainda.
            </p>
          ) : (
            <div className="space-y-2">
              {data.files.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[var(--surface-2)]/60 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{f.original_name}</div>
                      <div className="text-[10px] text-[var(--text-tertiary)] uppercase">
                        {f.kind} · {(f.size / 1024).toFixed(0)} KB
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAttachment(f.id)}
                    aria-label="Excluir anexo"
                    className="p-1.5 rounded-full hover:text-[var(--semantic-error)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Modo Prova Overlay */}
      {examModeOpen && (
        <div className="fixed inset-0 z-[100] bg-[var(--bg-canvas)] flex flex-col">
          <div className="px-4 sm:px-6 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-1)] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-display font-bold truncate">{data.exam.name}</div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                Modo Prova · salvamento automático ativo
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] font-mono-tabular text-sm font-bold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                {formatClock(totalSec)}
                {targetRemaining !== null && (
                  <span
                    className={`text-[10px] ml-1 ${
                      targetRemaining < 0 ? 'text-[var(--semantic-error)]' : 'text-[var(--text-tertiary)]'
                    }`}
                  >
                    ({targetRemaining < 0 ? `+${formatClock(-targetRemaining)}` : `restam ${formatClock(targetRemaining)}`})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTimerRunning((v) => !v)}
                className="h-9 w-9 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center"
                aria-label={timerRunning ? 'Pausar cronômetro' : 'Retomar cronômetro'}
              >
                {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <NoiseTriggerButton />
              <button
                type="button"
                onClick={() => {
                  setExamModeOpen(false);
                  setTimerRunning(false);
                  void persistState();
                }}
                className="h-9 px-3 rounded-full bg-[var(--surface-2)] text-xs font-semibold flex items-center gap-1.5"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          </div>

          <div className="px-4 py-2 border-b border-[var(--border-hairline)] flex items-center gap-1.5 overflow-x-auto bg-[var(--surface-1)]/60">
            {data.blueprint.sections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSectionId(s.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border ${
                  activeSectionId === s.id
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
                }`}
              >
                {s.name} · {formatClock(sectionTimes[s.id] ?? 0)}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-auto p-4 sm:p-6 max-w-4xl w-full mx-auto">
            {activeSection && renderSectionSheet(activeSection)}
          </div>
        </div>
      )}

      <CustomPrintableSheet
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        examName={data.exam.name}
        examDate={data.exam.date}
        boardName={data.template_meta?.board_name}
        blueprint={data.blueprint}
      />
    </div>
  );
}

export default CustomExamWorkspace;
