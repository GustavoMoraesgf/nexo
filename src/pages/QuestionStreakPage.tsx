import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Flame,
  Minus,
  RotateCcw,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { SpringModal } from '../components/MotionPrimitives';
import { QuestionBankPanel } from '../components/QuestionBankPanel';
import { useAppStore } from '../stores/useAppStore';
import { formatDateBR, formatMonthShort } from '../shared/rules';
import { shiftMonthIso } from '../shared/questionStreak';
import type { PracticeFile, QuestionStreakDay, QuestionStreakPayload } from '../shared/types';

function formatMonthTitle(monthIso: string): string {
  const [yStr, mStr] = monthIso.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return monthIso;
  const fullNames = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  return `${fullNames[m - 1]} de ${y}`;
}

export function QuestionStreakPage() {
  const { route, navigate, pushToast, playSound, bumpData, dataVersion } = useAppStore();

  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [payload, setPayload] = useState<QuestionStreakPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Monthly daily goal input
  const [goalInput, setGoalInput] = useState<string>('20');
  const [savingGoal, setSavingGoal] = useState<boolean>(false);

  // Day edit modal
  const [editingDay, setEditingDay] = useState<QuestionStreakDay | null>(null);
  const [dayCountInput, setDayCountInput] = useState<string>('');
  const [dayNoteInput, setDayNoteInput] = useState<string>('');
  const [savingDay, setSavingDay] = useState<boolean>(false);

  // Practice files (Questões Avulsas)
  const [practiceFiles, setPracticeFiles] = useState<PracticeFile[]>([]);
  const [uploadKind, setUploadKind] = useState<'lista' | 'prova' | 'gabarito'>('lista');
  const [uploadingFile, setUploadingFile] = useState<boolean>(false);
  const [autoTranscribeAvulsas, setAutoTranscribeAvulsas] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem('eh_qb_autotranscribe_avulsas') === '1' : false
  );

  const loadMonth = useCallback(async (month: string) => {
    try {
      setError(null);
      const data = await api.get<QuestionStreakPayload>(`/question-streak?month=${encodeURIComponent(month)}`);
      setPayload(data);
      setGoalInput(String(data.summary.dailyGoal));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar a ofensiva de questões.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPracticeFiles = useCallback(async () => {
    try {
      const rows = await api.get<PracticeFile[]>('/practice-files');
      setPracticeFiles(Array.isArray(rows) ? rows : []);
    } catch {
      // keep quiet
    }
  }, []);

  useEffect(() => {
    void loadMonth(selectedMonth);
    void loadPracticeFiles();
  }, [selectedMonth, dataVersion, loadMonth, loadPracticeFiles]);

  const handleToggleAutoTranscribeAvulsas = (next: boolean) => {
    setAutoTranscribeAvulsas(next);
    try {
      window.localStorage.setItem('eh_qb_autotranscribe_avulsas', next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const handleUploadPracticeFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || uploadingFile) return;
    setUploadingFile(true);
    const fd = new FormData();
    Array.from(fileList).forEach((f) => fd.append('files', f));
    fd.append('kind', uploadKind);
    try {
      const created = await api.upload<PracticeFile[]>('/practice-files', fd);
      await loadPracticeFiles();
      bumpData();
      pushToast({ message: 'Lista/arquivo anexado às questões avulsas!', tone: 'success' });

      const shouldProcess = Array.isArray(created) && created.length > 0 && (uploadKind === 'gabarito' || autoTranscribeAvulsas);
      if (shouldProcess) {
        const queuedIds: number[] = [];
        for (const pf of created) {
          if (pf?.id) {
            try {
              await api.post(`/question-transcribe/practice_file/${pf.id}`, {});
              queuedIds.push(pf.id);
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
        if (queuedIds.length > 0) {
          pushToast({
            message:
              uploadKind === 'gabarito'
                ? 'Extraindo gabarito das questões avulsas com Gemini...'
                : 'Transcrição com Gemini iniciada.',
            tone: 'info',
          });

          void (async () => {
            const pending = new Set(queuedIds);
            const errors: string[] = [];
            for (let attempt = 0; attempt < 90 && pending.size > 0; attempt++) {
              await new Promise((r) => setTimeout(r, 1500));
              for (const fid of Array.from(pending)) {
                try {
                  const st = await api.get<{ job: { status?: string; error_message?: string | null } | null }>(
                    `/question-transcribe/status/${fid}?kind=practice_file`
                  );
                  if (!st.job || st.job.status === 'done' || st.job.status === 'error') {
                    if (st.job?.status === 'error') {
                      errors.push(st.job.error_message || 'Falha na transcrição com Gemini.');
                    }
                    pending.delete(fid);
                  }
                } catch {
                  pending.delete(fid);
                }
              }
            }
            await loadPracticeFiles();
            bumpData();
            if (errors.length > 0) {
              pushToast({ message: errors[0], tone: 'error' });
            }
          })();
        }
      }
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Falha ao enviar arquivo de prática.',
        tone: 'error',
      });
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDeletePracticeFile = async (pf: PracticeFile) => {
    try {
      await api.del(`/practice-files/${pf.id}`);
      await loadPracticeFiles();
      bumpData();
      pushToast({
        message: `Arquivo "${pf.title}" movido para a lixeira.`,
        durationMs: 5000,
        undoAction: async () => {
          await api.post(`/trash/practice_files/${pf.id}/restore`);
          await loadPracticeFiles();
          bumpData();
        },
      });
    } catch {
      pushToast({ message: 'Não foi possível excluir o arquivo.', tone: 'error' });
    }
  };

  const openDayModal = useCallback((day: QuestionStreakDay) => {
    if (day.isFuture) return;
    setEditingDay(day);
    setDayCountInput(day.count !== null ? String(day.count) : '');
    setDayNoteInput(day.note ?? '');
  }, []);

  // Support deep link /ofensiva?logToday=1 from Global Search
  useEffect(() => {
    const qs = route.split('?')[1] || '';
    if (!qs) return;
    const sp = new URLSearchParams(qs);
    if (sp.get('logToday') !== '1' || !payload) return;
    const currentMonth = payload.todayIso.slice(0, 7);
    if (selectedMonth !== currentMonth) {
      setSelectedMonth(currentMonth);
      return;
    }
    const todayTile = payload.days.find((d) => d.date === payload.todayIso);
    if (todayTile && !todayTile.isFuture) {
      openDayModal(todayTile);
      navigate('/ofensiva');
    }
  }, [route, payload, selectedMonth, navigate, openDayModal]);

  const currentMonthIso = payload?.todayIso.slice(0, 7) ?? selectedMonth;
  const isViewingCurrentMonth = selectedMonth === currentMonthIso;

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.round(Number(goalInput));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 2000) {
      pushToast({ message: 'Informe uma meta diária entre 1 e 2000 questões.', tone: 'warning' });
      return;
    }
    setSavingGoal(true);
    try {
      const res = await api.put<{ ok: boolean; payload: QuestionStreakPayload }>('/question-streak/goal', {
        month: selectedMonth,
        daily_goal: parsed,
      });
      setPayload(res.payload);
      setGoalInput(String(res.payload.summary.dailyGoal));
      playSound('save_item');
      pushToast({ message: `Meta de ${formatMonthTitle(selectedMonth)} atualizada para ${parsed} questões/dia.`, tone: 'success' });
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao salvar meta diária.', tone: 'error' });
    } finally {
      setSavingGoal(false);
    }
  };

  const handleSaveDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDay) return;
    const rawTrimmed = dayCountInput.trim();
    if (rawTrimmed === '') {
      pushToast({ message: 'Digite a quantidade de questões ou use "Limpar registro".', tone: 'warning' });
      return;
    }
    const parsed = Math.round(Number(rawTrimmed));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 5000) {
      pushToast({ message: 'Informe uma quantidade válida entre 0 e 5000 questões.', tone: 'warning' });
      return;
    }
    setSavingDay(true);
    try {
      const res = await api.put<{ ok: boolean; payload: QuestionStreakPayload }>('/question-streak/day', {
        date: editingDay.date,
        count: parsed,
        note: dayNoteInput.trim() || null,
        month: selectedMonth,
      });
      setPayload(res.payload);
      setEditingDay(null);
      playSound('save_item');
      const goal = res.payload.summary.dailyGoal;
      pushToast({
        message:
          parsed >= goal
            ? `${formatDateBR(editingDay.date)}: ${parsed} questões — meta diária batida!`
            : `${formatDateBR(editingDay.date)}: ${parsed} questões registradas.`,
        tone: parsed >= goal ? 'success' : 'info',
      });
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao salvar dia.', tone: 'error' });
    } finally {
      setSavingDay(false);
    }
  };

  const handleClearDay = async () => {
    if (!editingDay) return;
    setSavingDay(true);
    try {
      const res = await api.put<{ ok: boolean; payload: QuestionStreakPayload }>('/question-streak/day', {
        date: editingDay.date,
        count: null,
        month: selectedMonth,
      });
      setPayload(res.payload);
      setEditingDay(null);
      playSound('save_item');
      pushToast({ message: `Registro de ${formatDateBR(editingDay.date)} removido.`, tone: 'info' });
      bumpData();
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao limpar dia.', tone: 'error' });
    } finally {
      setSavingDay(false);
    }
  };

  const summary = payload?.summary;

  const inheritedNote = useMemo(() => {
    if (!summary) return null;
    if (summary.hasExplicitGoal) return 'Meta configurada para este mês';
    if (summary.inheritedFromMonth) {
      const [yy, mm] = summary.inheritedFromMonth.split('-').map(Number);
      return `Herdada de ${formatMonthShort((mm || 1) - 1)}/${yy}`;
    }
    return 'Padrão inicial (20/dia)';
  }, [summary]);

  const remainingToday = useMemo(() => {
    if (!summary) return 0;
    return Math.max(0, summary.todayGoal - summary.todayQuestions);
  }, [summary]);

  return (
    <div className="space-y-6">
      {/* Header + Monthly Goal Editor */}
      <section className="rounded-[24px] liquid-glass p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">Ofensiva de Questões</h1>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-2xl">
              Defina uma meta diária para cada mês e acompanhe todos os dias na grade mensal.
              Sessões finalizadas no Timer com questões somam automaticamente no dia de hoje.
            </p>
            <p className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Simulados e Provas Anteriores não entram nesta contagem.</span>
            </p>
          </div>

          {/* Monthly Daily Goal Form */}
          <form
            onSubmit={handleSaveGoal}
            className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-3.5 flex flex-wrap items-center gap-3 shrink-0"
          >
            <div className="space-y-0.5 min-w-[140px]">
              <label htmlFor="qs-daily-goal" className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1">
                <Target className="w-3.5 h-3.5 text-[var(--accent)]" />
                Meta diária ({formatMonthShort((Number(selectedMonth.split('-')[1]) || 1) - 1)})
              </label>
              <div className="text-[11px] text-[var(--text-secondary)]">{inheritedNote ?? '—'}</div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <input
                  id="qs-daily-goal"
                  type="number"
                  min={1}
                  max={2000}
                  step={1}
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  aria-label="Meta diária de questões do mês"
                  className="w-24 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-sm font-mono-tabular font-semibold text-center focus:outline-none focus:border-[var(--accent)]"
                />
                <span className="text-[11px] text-[var(--text-tertiary)] ml-1.5">/dia</span>
              </div>
              <button
                type="submit"
                disabled={savingGoal}
                className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 disabled:opacity-60 transition-opacity"
              >
                <Check className="w-3.5 h-3.5" />
                {savingGoal ? 'Salvando...' : 'Salvar meta'}
              </button>
            </div>
          </form>
        </div>

        {/* Month Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]/60">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthIso(m, -1))}
              aria-label="Mês anterior"
              className="w-9 h-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-base sm:text-lg font-display font-bold min-w-[165px] text-center">
              {formatMonthTitle(selectedMonth)}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthIso(m, 1))}
              aria-label="Próximo mês"
              className="w-9 h-9 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonth(currentMonthIso)}
                className="ml-1 px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5"
              >
                <RotateCcw className="w-3 h-3" /> Mês atual
              </button>
            )}
          </div>

          {payload && (
            <button
              type="button"
              onClick={() => {
                if (!isViewingCurrentMonth) {
                  setSelectedMonth(currentMonthIso);
                  return;
                }
                const todayTile = payload.days.find((d) => d.date === payload.todayIso);
                if (todayTile && !todayTile.isFuture) openDayModal(todayTile);
              }}
              className="px-3.5 py-2 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/25 text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--accent)]/15 transition-colors"
            >
              <Flame className="w-3.5 h-3.5" />
              {isViewingCurrentMonth
                ? `Registrar hoje (${summary?.todayQuestions ?? 0}/${summary?.todayGoal ?? 20})`
                : 'Ir para hoje'}
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-500 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Cards */}
      {summary && (
        <section className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Ofensiva atual</span>
              <Flame className="w-3.5 h-3.5 text-[var(--accent)]" />
            </div>
            <div className="text-2xl font-display font-bold tabular-nums">
              {summary.currentStreak} {summary.currentStreak === 1 ? 'dia' : 'dias'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {summary.todayHit
                ? 'Meta de hoje batida!'
                : summary.currentStreak > 0
                  ? `Faltam ${remainingToday}q hoje para manter`
                  : remainingToday > 0
                    ? `Faça ${remainingToday}q hoje para iniciar`
                    : 'Sem registro hoje'}
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Maior ofensiva</span>
              <Trophy className="w-3.5 h-3.5 text-[var(--accent)]" />
            </div>
            <div className="text-2xl font-display font-bold tabular-nums">
              {summary.bestStreak} {summary.bestStreak === 1 ? 'dia' : 'dias'}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">Recorde histórico geral</div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Total no mês</span>
              <TrendingUp className="w-3.5 h-3.5 text-[var(--accent)]" />
            </div>
            <div className="text-2xl font-display font-bold tabular-nums">
              {summary.totalQuestions.toLocaleString('pt-BR')}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
              {summary.recordedDaysCount} {summary.recordedDaysCount === 1 ? 'dia registrado' : 'dias registrados'}
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Dias na meta</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <div className="text-2xl font-display font-bold tabular-nums">
              {summary.daysHit}/{summary.daysEligible}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
              {summary.daysHitRatioPct}% dos dias do período
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Média diária</span>
              <Target className="w-3.5 h-3.5 text-[var(--accent)]" />
            </div>
            <div className="text-2xl font-display font-bold tabular-nums">
              {summary.dailyAverage.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] font-mono-tabular">
              {summary.recordedDaysCount > 0
                ? `${summary.recordedAverage.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} q/dia ativo`
                : 'Meta: ' + summary.dailyGoal + ' q/dia'}
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-tertiary)]">
              <span>Progresso do mês</span>
              <span className="font-mono-tabular font-semibold text-[var(--accent)]">{summary.monthlyProgressPct}%</span>
            </div>
            <div className="text-sm font-mono-tabular font-bold">
              {summary.totalQuestions.toLocaleString('pt-BR')} / {summary.targetMonthQuestions.toLocaleString('pt-BR')}
            </div>
            <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${summary.monthlyProgressPct}%` }}
              />
            </div>
          </div>
        </section>
      )}

      {/* Monthly Grid (Days 1..31) */}
      <section className="rounded-[24px] liquid-glass p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold">Grade mensal (dias 1 a {payload?.days.length ?? 30})</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Clique em qualquer dia até hoje para informar ou ajustar quantas questões você resolveu.
            </p>
          </div>

          {/* Legend with icon + color + label (never color-only) */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span className="w-4 h-4 rounded-md bg-[var(--surface-2)] border border-[var(--border-hairline)] inline-flex items-center justify-center">
                <Minus className="w-2.5 h-2.5 text-[var(--text-tertiary)]" />
              </span>
              Sem registro
            </span>
            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
              <span className="w-4 h-4 rounded-md bg-red-500/15 border border-red-500/40 inline-flex items-center justify-center">
                <AlertCircle className="w-2.5 h-2.5" />
              </span>
              Abaixo da meta
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <span className="w-4 h-4 rounded-md bg-emerald-500/15 border border-emerald-500/40 inline-flex items-center justify-center">
                <CheckCircle2 className="w-2.5 h-2.5" />
              </span>
              Meta batida ({summary?.dailyGoal ?? 20}+)
            </span>
          </div>
        </div>

        {loading && !payload ? (
          <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2.5">
            {Array.from({ length: 30 }).map((_, idx) => (
              <div key={idx} className="h-24 rounded-2xl bg-[var(--surface-2)]/60 animate-pulse" />
            ))}
          </div>
        ) : payload ? (
          <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 gap-2.5">
            {payload.days.map((day) => {
              const statusStyles =
                day.status === 'hit'
                  ? 'bg-emerald-500/12 border-emerald-500/45 hover:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                  : day.status === 'below'
                    ? 'bg-red-500/12 border-red-500/45 hover:bg-red-500/18 text-red-700 dark:text-red-300'
                    : day.status === 'future'
                      ? 'bg-[var(--surface-2)]/30 border-[var(--border-hairline)]/50 opacity-45 cursor-not-allowed text-[var(--text-tertiary)]'
                      : 'bg-[var(--surface-2)]/75 border-[var(--border-hairline)] hover:border-[var(--accent)]/50 hover:bg-[var(--surface-2)] text-[var(--text-secondary)]';

              return (
                <button
                  key={day.date}
                  type="button"
                  disabled={day.isFuture}
                  onClick={() => openDayModal(day)}
                  aria-label={`Dia ${day.dayNumber} (${day.weekdayShort}): ${
                    day.isFuture
                      ? 'futuro'
                      : day.count === null
                        ? 'sem registro'
                        : `${day.count} questões`
                  }`}
                  className={`group relative rounded-2xl border p-3 text-left transition-all flex flex-col justify-between min-h-[96px] ${statusStyles} ${
                    day.isToday ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-transparent' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-xs font-mono-tabular font-bold text-[var(--text-primary)]">
                        {String(day.dayNumber).padStart(2, '0')}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">
                        {day.weekdayShort}
                      </span>
                    </div>
                    {day.isToday ? (
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase bg-[var(--accent)] text-[var(--accent-fg)]">
                        Hoje
                      </span>
                    ) : day.status === 'hit' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : day.status === 'below' ? (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Minus className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    )}
                  </div>

                  <div className="my-1">
                    {day.isFuture ? (
                      <span className="text-lg font-display font-bold tabular-nums">—</span>
                    ) : day.count !== null ? (
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-display font-bold tabular-nums text-[var(--text-primary)]">
                          {day.count}
                        </span>
                        <span className="text-[10px] font-medium">q</span>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-[var(--text-tertiary)]">Sem reg.</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 text-[10px] w-full">
                    <span>
                      {day.status === 'hit'
                        ? 'Meta'
                        : day.status === 'below'
                          ? `Faltou ${Math.max(0, day.goal - (day.count ?? 0))}`
                          : day.isFuture
                            ? 'Futuro'
                            : 'Registrar'}
                    </span>
                    {day.timerCount > 0 && (
                      <span
                        title={`${day.timerCount} questões vindas do Timer`}
                        className="inline-flex items-center gap-0.5 font-mono-tabular opacity-85"
                      >
                        <Clock className="w-2.5 h-2.5" />
                        {day.timerCount}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Questões Avulsas · Anexos & Banco de Questões Local */}
      <section className="space-y-4">
        <div className="rounded-[24px] liquid-glass p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-bold flex items-center gap-2">
                <FileText className="w-4 h-4 text-[var(--accent)]" />
                Listas & Cadernos de Questões Avulsas
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Anexe listas em PDF ou imagem para transcrever questões localmente, treinar com cronômetro e estimar dificuldade.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Tipo de arquivo avulso"
                value={uploadKind}
                onChange={(e) => setUploadKind(e.target.value as 'lista' | 'prova' | 'gabarito')}
                className="rounded-lg bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs"
              >
                <option value="lista">Lista de exercícios</option>
                <option value="prova">Prova avulsa</option>
                <option value="gabarito">Gabarito</option>
              </select>
              <label className="cursor-pointer px-3.5 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingFile ? 'Enviando...' : 'Anexar PDF/Imagem'}</span>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  multiple
                  disabled={uploadingFile}
                  onChange={(e) => {
                    void handleUploadPracticeFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {practiceFiles.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {practiceFiles.map((pf) => (
                <div
                  key={pf.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{pf.title || pf.original_name}</div>
                    <div className="text-[10px] text-[var(--text-tertiary)] font-mono-tabular">
                      {pf.kind} · {pf.questions_count ?? 0} q.
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Excluir ${pf.title}`}
                    onClick={() => handleDeletePracticeFile(pf)}
                    className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <QuestionBankPanel
          practiceFiles={practiceFiles}
          autoTranscribeEnabled={autoTranscribeAvulsas}
          onToggleAutoTranscribe={handleToggleAutoTranscribeAvulsas}
          onQuestionsChanged={() => {
            void loadPracticeFiles();
          }}
          title="Banco de Questões · Avulsas"
        />
      </section>

      {/* Modal: Register/Edit Day Questions */}
      <SpringModal
        open={Boolean(editingDay)}
        onClose={() => setEditingDay(null)}
        ariaLabel="Registrar questões do dia"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        {editingDay && (
          <form onSubmit={handleSaveDay} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-bold">
                  Dia {String(editingDay.dayNumber).padStart(2, '0')} · {editingDay.weekdayShort}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {formatDateBR(editingDay.date)} · Meta do mês: <strong className="font-mono-tabular">{editingDay.goal} questões</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDay(null)}
                aria-label="Fechar modal"
                className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingDay.timerCount > 0 && (
              <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/25 px-3 py-2 text-xs text-[var(--accent)] flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  Inclui <strong className="font-mono-tabular">{editingDay.timerCount}</strong> questão(ões) somadas pelo Timer neste dia.
                </span>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="qs-day-count" className="block text-xs font-medium text-[var(--text-secondary)]">
                Total de questões feitas neste dia
              </label>
              <input
                id="qs-day-count"
                type="number"
                min={0}
                max={5000}
                step={1}
                autoFocus
                value={dayCountInput}
                onChange={(e) => setDayCountInput(e.target.value)}
                placeholder={`Ex.: ${editingDay.goal}`}
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-lg font-mono-tabular font-bold focus:outline-none focus:border-[var(--accent)]"
              />

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {[5, 10, 20, 30].map((inc) => (
                  <button
                    key={inc}
                    type="button"
                    onClick={() => {
                      const cur = Math.max(0, Math.round(Number(dayCountInput) || 0));
                      setDayCountInput(String(cur + inc));
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-mono-tabular font-medium"
                  >
                    +{inc}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDayCountInput(String(editingDay.goal))}
                  className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/25 text-xs font-semibold"
                >
                  Meta ({editingDay.goal})
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="qs-day-note" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Observação rápida (opcional)
              </label>
              <input
                id="qs-day-note"
                type="text"
                maxLength={240}
                value={dayNoteInput}
                onChange={(e) => setDayNoteInput(e.target.value)}
                placeholder="Ex.: Lista de estequiometria + eletroquímica"
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-xs focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {editingDay.count !== null ? (
                <button
                  type="button"
                  disabled={savingDay}
                  onClick={handleClearDay}
                  className="px-3.5 py-2 rounded-full border border-red-500/35 text-red-500 hover:bg-red-500/10 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpar registro
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDay(null)}
                  className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingDay}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-60"
                >
                  {savingDay ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </form>
        )}
      </SpringModal>
    </div>
  );
}
