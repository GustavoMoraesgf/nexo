import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckSquare, ChevronDown, ChevronUp, Edit3, History, Plus, Trash2, Upload, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { computeStudyDay, formatDateBR } from '../shared/rules';
import type { PracticeFile, PracticeLog, PracticeSource, Subject } from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { LiquidDatePicker } from './LiquidDatePicker';
import { LiquidSelect } from './LiquidSelect';
import { SegmentedPills, SpringModal } from './MotionPrimitives';
import { QuestionBankPanel } from './QuestionBankPanel';
import { TopicSelector, findSyllabusTopic, matchTopicToEnemArea } from './TopicSelector';

const SOURCE_OPTIONS: Array<{ value: PracticeSource; label: string }> = [
  { value: 'lista', label: 'Lista de exercícios' },
  { value: 'livro', label: 'Livro / Apostila' },
  { value: 'plataforma', label: 'Plataforma / Banco' },
  { value: 'outro', label: 'Outro material' },
];

const QUICK_TOTAL_PRESETS = [5, 10, 15, 20, 30];

export function PracticeLogModal() {
  const { pushToast, bumpData, playSound, settings, dataVersion } = useAppStore();
  const rolloverHour = Number(settings.rolloverHour ?? 5);

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'log' | 'history' | 'bank'>('log');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [logs, setLogs] = useState<PracticeLog[]>([]);
  const [practiceFiles, setPracticeFiles] = useState<PracticeFile[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [autoTranscribeAvulsas, setAutoTranscribeAvulsas] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem('eh_qb_autotranscribe_avulsas') === '1' : false
  );
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Quick capture form
  const [syllabusKey, setSyllabusKey] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [total, setTotal] = useState<number>(10);
  const [correct, setCorrect] = useState<number>(7);
  const [showDetails, setShowDetails] = useState(false);
  const [source, setSource] = useState<PracticeSource>('lista');
  const [sourceLabel, setSourceLabel] = useState('');
  const [date, setDate] = useState(() => computeStudyDay(Date.now(), rolloverHour));
  const [blank, setBlank] = useState<number>(0);
  const [timeMin, setTimeMin] = useState<string>('');
  const [difficulty, setDifficulty] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [createErrors, setCreateErrors] = useState(false);
  const [scheduleReview, setScheduleReview] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // History inline edit
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTotal, setEditTotal] = useState<number>(10);
  const [editCorrect, setEditCorrect] = useState<number>(7);
  const [editSourceLabel, setEditSourceLabel] = useState('');
  const [editNote, setEditNote] = useState('');

  const recentTopicKeys = useMemo(
    () => Array.from(new Set(logs.map((l) => l.syllabus_key).filter((k): k is string => Boolean(k)))).slice(0, 10),
    [logs]
  );

  const loadData = async () => {
    setLoadingLogs(true);
    try {
      const [subs, list, files] = await Promise.all([
        api.get<Subject[]>('/subjects'),
        api.get<PracticeLog[]>('/practice'),
        api.get<PracticeFile[]>('/practice-files').catch(() => [] as PracticeFile[]),
      ]);
      setSubjects(Array.isArray(subs) ? subs : []);
      setLogs(Array.isArray(list) ? list : []);
      setPracticeFiles(Array.isArray(files) ? files : []);
    } catch {
      // keep UI calm
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    const handleOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        syllabusKey?: string | null;
        subjectId?: number | null;
        initialTab?: 'log' | 'history';
        suggestedTotal?: number | null;
      }>).detail;
      const nextKey = detail?.syllabusKey ?? null;
      setSyllabusKey(nextKey);
      setDate(computeStudyDay(Date.now(), rolloverHour));
      setActiveTab(detail?.initialTab ?? 'log');
      setShowDetails(false);
      setEditingId(null);
      setCreateErrors(false);
      setScheduleReview(false);
      if (detail?.suggestedTotal && Number.isFinite(detail.suggestedTotal) && detail.suggestedTotal >= 1) {
        const safeTotal = Math.min(1000, Math.round(detail.suggestedTotal));
        setTotal(safeTotal);
        setCorrect(Math.max(0, Math.round(safeTotal * 0.7)));
      }
      if (detail?.subjectId) {
        setSubjectId(detail.subjectId);
      } else {
        setSubjectId('');
      }
      setOpen(true);
    };
    window.addEventListener('nexo:open-practice-log', handleOpen);
    window.addEventListener('enemhub:open-practice-log', handleOpen);
    return () => {
      window.removeEventListener('nexo:open-practice-log', handleOpen);
      window.removeEventListener('enemhub:open-practice-log', handleOpen);
    };
  }, [rolloverHour]);

  useEffect(() => {
    if (!open) return;
    void loadData();
  }, [open, dataVersion]);

  // Auto-match subject when topic changes if user hasn't picked one explicitly
  const handleTopicChange = (nextKey: string | null) => {
    setSyllabusKey(nextKey);
    if (!nextKey || subjects.length === 0) return;
    const topic = findSyllabusTopic(nextKey);
    if (!topic) return;
    const discLower = topic.discipline.toLowerCase();
    const areaCode = matchTopicToEnemArea(topic);
    const byName = subjects.find(
      (s) =>
        s.name.toLowerCase().includes(discLower) ||
        discLower.includes(s.name.toLowerCase())
    );
    const byArea = byName || subjects.find((s) => s.area === areaCode);
    if (byArea) setSubjectId(byArea.id);
  };

  const handleTotalChange = (nextTotal: number) => {
    const safeTotal = Math.max(1, Math.min(1000, Math.round(nextTotal) || 1));
    setTotal(safeTotal);
    if (correct > safeTotal) setCorrect(safeTotal);
    if (correct + blank > safeTotal) setBlank(Math.max(0, safeTotal - correct));
  };

  const handleCorrectChange = (nextCorrect: number) => {
    const safeCorrect = Math.max(0, Math.min(total, Math.round(nextCorrect) || 0));
    setCorrect(safeCorrect);
    if (safeCorrect + blank > total) setBlank(Math.max(0, total - safeCorrect));
  };

  const accuracyPct = total > 0 ? Math.round((correct / total) * 100) : 0;
  const rawAccuracyPct = total > 0 ? (correct / total) * 100 : 0;
  const wrongCount = Math.max(0, total - correct - blank);
  const errorsPreviewCount = Math.min(10, wrongCount);
  const canCreateErrors = wrongCount > 0;
  const canScheduleReview = Boolean(syllabusKey) && rawAccuracyPct < 70;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (total < 1) {
      pushToast({ message: 'Informe ao menos 1 questão.', tone: 'warning' });
      return;
    }
    if (correct > total || correct + blank > total) {
      pushToast({ message: 'Acertos + em branco não podem ultrapassar o total.', tone: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      const parsedMin = timeMin.trim() ? Number(timeMin) : NaN;
      const createdRes = await api.post<PracticeLog>('/practice', {
        date,
        syllabus_key: syllabusKey || null,
        subject_id: subjectId ? Number(subjectId) : null,
        source,
        source_label: sourceLabel.trim() || null,
        total,
        correct,
        blank,
        time_sec: Number.isFinite(parsedMin) && parsedMin > 0 ? Math.round(parsedMin * 60) : null,
        perceived_difficulty: difficulty,
        note: note.trim() || null,
        create_errors: createErrors && canCreateErrors,
        schedule_review: scheduleReview && canScheduleReview,
      });
      playSound('save_item');
      const parts = [`${correct}/${total} (${accuracyPct}%) registrado`];
      const errorsCreated = Number(createdRes?.errors_created ?? 0);
      if (errorsCreated > 0) {
        parts.push(`${errorsCreated} ${errorsCreated === 1 ? 'erro criado' : 'erros criados'}`);
      }
      if (createdRes?.review_action === 'created') {
        parts.push('revisão agendada');
      } else if (createdRes?.review_action === 'logged') {
        parts.push('revisão atualizada');
      }
      pushToast({
        message: parts.join(' · '),
        tone: 'success',
      });
      setNote('');
      setSourceLabel('');
      setTimeMin('');
      setBlank(0);
      setDifficulty(null);
      setCreateErrors(false);
      setScheduleReview(false);
      bumpData();
      setOpen(false);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao registrar bateria de questões.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (log: PracticeLog) => {
    setEditingId(log.id);
    setEditTotal(log.total);
    setEditCorrect(log.correct);
    setEditSourceLabel(log.source_label || '');
    setEditNote(log.note || '');
  };

  const handleSaveEdit = async (log: PracticeLog) => {
    const safeTotal = Math.max(1, editTotal);
    const safeCorrect = Math.max(0, Math.min(safeTotal, editCorrect));
    try {
      await api.patch(`/practice/${log.id}`, {
        total: safeTotal,
        correct: safeCorrect,
        source_label: editSourceLabel.trim() || null,
        note: editNote.trim() || null,
      });
      setEditingId(null);
      playSound('save_item');
      bumpData();
      pushToast({ message: 'Registro de prática atualizado.', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Falha ao atualizar registro.',
        tone: 'error',
      });
    }
  };

  const handleDeleteLog = async (log: PracticeLog) => {
    try {
      await api.del(`/practice/${log.id}`);
      bumpData();
      pushToast({
        message: `Registro (${log.correct}/${log.total}) movido para a lixeira.`,
        durationMs: 5000,
        undoAction: async () => {
          await api.post(`/trash/practice_log/${log.id}/restore`);
          bumpData();
        },
      });
    } catch {
      pushToast({ message: 'Não foi possível excluir o registro.', tone: 'error' });
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={() => setOpen(false)}
      ariaLabel="Registrar questões avulsas"
      zIndexClass="z-[85]"
      panelClassName="w-full max-w-lg rounded-[22px] liquid-modal p-5 sm:p-6 max-h-[90vh] overflow-y-auto"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
              Questões avulsas (fora de simulados)
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Registro exclusivo de listas, livros e bancos — nunca duplica seus simulados.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar registro de questões"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] inline-flex text-xs">
          <SegmentedPills
            groupId="practice-modal-tab"
            value={activeTab}
            onChange={setActiveTab}
            buttonClassName="px-3.5 py-1.5"
            options={[
              { value: 'log' as const, label: 'Registrar agora', icon: <Plus className="w-3.5 h-3.5" /> },
              { value: 'history' as const, label: `Histórico (${logs.length})`, icon: <History className="w-3.5 h-3.5" /> },
              { value: 'bank' as const, label: `Anexos & Banco (${practiceFiles.length})`, icon: <BookOpen className="w-3.5 h-3.5" /> },
            ]}
          />
        </div>

        {activeTab === 'log' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Step 1: Topic */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                1. Conteúdo do edital (recomendado para domínio bayesiano)
              </label>
              <TopicSelector
                value={syllabusKey}
                onChange={(k) => handleTopicChange(k)}
                recentTopicKeys={recentTopicKeys}
                placeholder="Buscar assunto (ex.: Porcentagem, Circuitos, Estequiometria...)"
              />
            </div>

            {/* Step 2: Total Questions */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-[var(--text-secondary)]">2. Quantas questões você fez?</label>
                <span className="text-[11px] text-[var(--text-tertiary)]">Toque rápido ou digite</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_TOTAL_PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleTotalChange(n)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono-tabular font-semibold border transition-colors ${
                      total === n
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                        : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={1000}
                  aria-label="Total de questões"
                  value={total}
                  onChange={(e) => handleTotalChange(Number(e.target.value))}
                  className="w-20 ml-auto px-3 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular font-semibold text-right"
                />
              </div>
            </div>

            {/* Step 3: Correct count */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-[var(--text-secondary)]">3. Quantas acertou?</label>
                <span className="font-mono-tabular font-bold text-[var(--accent)]">
                  {correct}/{total} · {accuracyPct}% de acerto
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={total}
                  value={correct}
                  onChange={(e) => handleCorrectChange(Number(e.target.value))}
                  aria-label="Controle deslizante de acertos"
                  className="flex-1 accent-[var(--accent)]"
                />
                <input
                  type="number"
                  min={0}
                  max={total}
                  aria-label="Quantidade de acertos"
                  value={correct}
                  onChange={(e) => handleCorrectChange(Number(e.target.value))}
                  className="w-20 px-3 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono-tabular font-semibold text-right"
                />
              </div>
            </div>

            {/* Optional post-save integrations (single transaction on POST /practice) */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/40 divide-y divide-[var(--border-hairline)]/60">
              <label
                className={`flex items-start gap-2.5 p-3 cursor-pointer select-none ${
                  !canCreateErrors ? 'opacity-55 cursor-not-allowed' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={createErrors && canCreateErrors}
                  disabled={!canCreateErrors}
                  onChange={(e) => setCreateErrors(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Criar erro(s) no Caderno de Erros
                  </div>
                  <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                    {!canCreateErrors
                      ? 'Nenhuma questão errada para registrar (total − acertos − brancos = 0).'
                      : wrongCount > 10
                        ? `Cria ${errorsPreviewCount} erros (limite de 10 por registro, de ${wrongCount} erradas) · revisão em 1 dia.`
                        : `Cria ${errorsPreviewCount} ${errorsPreviewCount === 1 ? 'erro' : 'erros'} com origem "questões" e revisão em 1 dia.`}
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 cursor-pointer select-none ${
                  !canScheduleReview ? 'opacity-55 cursor-not-allowed' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={scheduleReview && canScheduleReview}
                  disabled={!canScheduleReview}
                  onChange={(e) => setScheduleReview(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Agendar revisão do tópico
                  </div>
                  <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                    {canScheduleReview
                      ? `Cria ou atualiza a revisão espaçada do tópico (${accuracyPct}% de acerto, abaixo de 70%).`
                      : !syllabusKey
                        ? 'Escolha um tópico do edital acima para habilitar.'
                        : 'Disponível quando o aproveitamento fica abaixo de 70%.'}
                  </div>
                </div>
              </label>
            </div>

            {/* Optional collapsible details */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50 p-3 space-y-3">
              <button
                type="button"
                onClick={() => setShowDetails((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>Mais detalhes (matéria, fonte, tempo, dificuldade)</span>
                {showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {showDetails && (
                <div className="space-y-3 pt-1 border-t border-[var(--border-hairline)]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Matéria (opcional)</label>
                      <LiquidSelect
                        compact
                        ariaLabel="Matéria da prática"
                        value={subjectId}
                        onChange={(v) => setSubjectId(v ? Number(v) : '')}
                        options={[
                          { value: '', label: 'Detectar pelo tópico' },
                          ...subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color })),
                        ]}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Fonte</label>
                      <LiquidSelect
                        compact
                        ariaLabel="Fonte das questões"
                        value={source}
                        onChange={(v) => setSource(v as PracticeSource)}
                        options={SOURCE_OPTIONS}
                        className="w-full"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Data</label>
                      <LiquidDatePicker
                        compact
                        required
                        ariaLabel="Data da prática"
                        value={date}
                        onChange={(iso) => setDate(iso)}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Em branco</label>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, total - correct)}
                        value={blank}
                        onChange={(e) => setBlank(Math.max(0, Math.min(total - correct, Number(e.target.value) || 0)))}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Tempo (min)</label>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        placeholder="opc."
                        value={timeMin}
                        onChange={(e) => setTimeMin(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Rótulo / caderno (opcional)</label>
                      <input
                        type="text"
                        placeholder="Ex.: Apostila Bernoulli Cap. 4"
                        value={sourceLabel}
                        onChange={(e) => setSourceLabel(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Dificuldade percebida</label>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((lv) => (
                          <button
                            key={lv}
                            type="button"
                            onClick={() => setDifficulty((prev) => (prev === lv ? null : lv))}
                            className={`flex-1 py-1 rounded-lg border text-xs font-mono-tabular ${
                              difficulty === lv
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent font-semibold'
                                : 'bg-[var(--surface-1)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {lv}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Observação rápida</label>
                    <input
                      type="text"
                      placeholder="Ex.: Errei 2 questões de conversão de unidades"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
              >
                {submitting ? 'Salvando...' : 'Salvar prática'}
              </button>
            </div>
          </form>
        ) : activeTab === 'history' ? (
          <div className="space-y-2.5 max-h-[58vh] overflow-y-auto pr-1">
            {loadingLogs ? (
              <p className="py-8 text-center text-xs text-[var(--text-tertiary)]">Carregando histórico...</p>
            ) : logs.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-tertiary)]">
                Nenhuma bateria de questões avulsas registrada ainda.
              </p>
            ) : (
              logs.map((log) => {
                const pct = log.total > 0 ? Math.round((log.correct / log.total) * 100) : 0;
                const isEditing = editingId === log.id;
                const topic = findSyllabusTopic(log.syllabus_key);

                return (
                  <div
                    key={log.id}
                    className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/55 p-3 space-y-2"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="text-[11px] text-[var(--text-secondary)]">
                            Acertos
                            <input
                              type="number"
                              min={0}
                              max={editTotal}
                              value={editCorrect}
                              onChange={(e) => setEditCorrect(Number(e.target.value))}
                              className="mt-0.5 w-full px-2 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                            />
                          </label>
                          <label className="text-[11px] text-[var(--text-secondary)]">
                            Total
                            <input
                              type="number"
                              min={1}
                              value={editTotal}
                              onChange={(e) => setEditTotal(Number(e.target.value))}
                              className="mt-0.5 w-full px-2 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                            />
                          </label>
                        </div>
                        <input
                          type="text"
                          value={editSourceLabel}
                          onChange={(e) => setEditSourceLabel(e.target.value)}
                          placeholder="Rótulo / fonte"
                          className="w-full px-2 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                        />
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="Observação"
                          className="w-full px-2 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-lg text-[11px] border border-[var(--border-hairline)]"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(log)}
                            className="px-2.5 py-1 rounded-lg text-[11px] bg-[var(--accent)] text-[var(--accent-fg)] font-semibold"
                          >
                            Salvar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate">
                            {topic ? topic.title : log.subject_name || 'Prática geral'}
                          </div>
                          <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular mt-0.5">
                            {formatDateBR(log.date)} ·{' '}
                            <span className="font-semibold text-[var(--text-primary)]">
                              {log.correct}/{log.total} ({pct}%)
                            </span>
                            {log.source_label ? ` · ${log.source_label}` : ` · ${log.source}`}
                            {log.time_sec ? ` · ${Math.round(log.time_sec / 60)} min` : ''}
                          </div>
                          {log.note && <p className="text-[11px] text-[var(--text-secondary)] mt-1">{log.note}</p>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label="Editar registro"
                            onClick={() => startEditing(log)}
                            className="p-1.5 rounded-full hover:bg-[var(--surface-1)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Excluir registro"
                            onClick={() => handleDeleteLog(log)}
                            className="p-1.5 rounded-full hover:bg-[var(--surface-1)] text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="space-y-3 max-h-[62vh] overflow-y-auto pr-1">
            <div className="rounded-xl bg-[var(--surface-2)]/65 border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-secondary)]">
                Anexe PDF ou imagem desta bateria de questões para transcrever localmente.
              </span>
              <label className="cursor-pointer px-3 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingFile ? 'Enviando...' : 'Anexar arquivo'}</span>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  multiple
                  disabled={uploadingFile}
                  onChange={async (e) => {
                    const fList = e.target.files;
                    if (!fList || fList.length === 0) return;
                    setUploadingFile(true);
                    const fd = new FormData();
                    Array.from(fList).forEach((f) => fd.append('files', f));
                    fd.append('kind', 'lista');
                    if (syllabusKey) fd.append('syllabus_key', syllabusKey);
                    if (subjectId) fd.append('subject_id', String(subjectId));
                    try {
                      const created = await api.upload<PracticeFile[]>('/practice-files', fd);
                      await loadData();
                      bumpData();
                      pushToast({ message: 'Arquivo anexado!', tone: 'success' });
                      if (autoTranscribeAvulsas && Array.isArray(created)) {
                        for (const pf of created) {
                          if (pf?.id) {
                            try {
                              await api.post(`/question-transcribe/practice_file/${pf.id}`, {});
                              pushToast({ message: 'Transcrição com Gemini iniciada!', tone: 'info' });
                            } catch (transErr) {
                              pushToast({
                                message:
                                  transErr instanceof ApiError
                                    ? transErr.message
                                    : 'Não foi possível iniciar a transcrição com Gemini.',
                                tone: 'error',
                              });
                            }
                          }
                        }
                      }
                    } catch (err) {
                      pushToast({
                        message: err instanceof ApiError ? err.message : 'Falha ao enviar arquivo.',
                        tone: 'error',
                      });
                    } finally {
                      setUploadingFile(false);
                      e.target.value = '';
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>

            <QuestionBankPanel
              compact
              practiceFiles={practiceFiles}
              syllabusKey={syllabusKey ?? undefined}
              autoTranscribeEnabled={autoTranscribeAvulsas}
              onToggleAutoTranscribe={(next) => {
                setAutoTranscribeAvulsas(next);
                try {
                  window.localStorage.setItem('eh_qb_autotranscribe_avulsas', next ? '1' : '0');
                } catch {
                  // ignore
                }
              }}
              onQuestionsChanged={() => {
                void loadData();
              }}
              title="Questões avulsas transcritas"
            />
          </div>
        )}
      </div>
    </SpringModal>
  );
}
