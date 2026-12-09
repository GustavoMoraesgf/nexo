import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Trash2,
  RotateCw,
  CheckCircle2,
  Target,
  Award,
  Calculator,
  BookMarked,
  ExternalLink,
  RotateCcw,
  Settings,
  Sun,
  Moon,
  Monitor,
  AlertTriangle,
  Smartphone,
  X,
  Search,
  Palette,
  Sliders,
  LayoutGrid,
  RefreshCw,
  Hourglass,
  Volume2,
  ShieldAlert,
  Download,
  Laptop,
  BookOpen,
  Sparkles,
  CalendarDays,
  ArrowLeft,
  ChevronDown,
  Clock,
  Check,
  KeyRound,
  LogOut,
  ShieldCheck,
  UserCog,
  Camera,
} from 'lucide-react';
import { UserAvatar } from '../components/UserAvatar';
import { api, ApiError, getBackendEngine } from '../lib/api';
import { downloadOfflineWindowsBundle } from '../lib/localFiles';
import { playSoundEffect } from '../lib/sounds';
import { ColorPicker } from '../components/ColorPicker';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { BackupRestoreSection } from '../components/BackupRestoreSection';
import { SegmentedPills, SpringModal, TactileBackButton } from '../components/MotionPrimitives';
import { useAppStore } from '../stores/useAppStore';
import { AUTH_PROFILE_COLORS } from '../shared/backend/auth';
import {
  ACCENT_COLOR_PRESETS,
  DEFAULT_POMODORO_CONFIG,
  MAX_QUICK_DOCK_ITEMS,
  computeStudyDay,
  formatDateBR,
  getExamBlockMeta,
  normalizeDockScrollMode,
} from '../shared/rules';
import {
  DATE_FORMAT_PRESETS,
  DATE_TOKENS,
  DEFAULT_DATE_HEADER_FORMAT,
  findUnknownDateTokens,
  formatHeaderDate,
  type DateHeaderCase,
} from '../shared/dateFormats';
import {
  DEFAULT_EXAM_TIMER_CONFIG,
  formatMinutesCompact,
  normalizeExamTimerConfig,
  splitMinutesToHM,
} from '../shared/examTimers';
import type {
  AuthSessionInfo,
  DockScrollMode,
  ErrorNote,
  ExamBoard,
  ExamSession,
  ExamTimerConfig,
  Goal,
  LibraryItem,
  Repertoire,
  Subject,
  ThemeMode,
} from '../shared/types';
export { ErrorsPage } from './ErrorsPage';
export { ReviewsPage } from './ReviewsPage';

// ErrorsPage movida para src/pages/ErrorsPage.tsx
// ReviewsPage movida para src/pages/ReviewsPage.tsx (Fase 2: SM-2 + Flashcards)

// ============================================================
// 3. METAS, CONQUISTAS E CALCULADORA SISU (/metas)
// ============================================================
export function GoalsPage() {
  const { pushToast, bumpData, dataVersion, playSound } = useAppStore();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState(30);
  const [unit, setUnit] = useState('horas');

  const [goalKind, setGoalKind] = useState<Goal['kind']>('custom');
  const goalTitleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onNewGoal = (e: Event) => {
      const prefill = (e as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      if (prefill?.title) setTitle(prefill.title);
      window.setTimeout(() => goalTitleInputRef.current?.focus(), 40);
    };
    window.addEventListener('enemhub:new-goal', onNewGoal);
    return () => window.removeEventListener('enemhub:new-goal', onNewGoal);
  }, []);

  // SISU Weighted Calculator
  const [sisuScores, setSisuScores] = useState({ LC: 650, CH: 680, CN: 670, MT: 760, RED: 920 });
  const [sisuWeights, setSisuWeights] = useState({ LC: 1, CH: 1, CN: 2, MT: 3, RED: 3 });

  // Live achievements stats
  const [achStats, setAchStats] = useState({
    totalHours: 0,
    weeklyHours: 0,
    essayBest: 0,
    examsDone: 0,
    examBestPct: 0,
  });

  useEffect(() => {
    Promise.all([
      api.get<Goal[]>('/goals'),
      api.get<{ total_sec: number }>('/stats/study?granularity=cycle&from=2020-01-01&to=2030-12-31'),
      api.get<{ weekHours: number }>('/dashboard'),
      api.get<Array<{ total: number | null; exam_board?: ExamBoard }>>('/essays'),
      api.get<Array<{ status: string; percent?: number }>>('/exams'),
    ])
      .then(([g, st, dash, es, ex]) => {
        setGoals(g);
        const best = es
          .filter((e) => !e.exam_board || e.exam_board === 'ENEM')
          .reduce((m, e) => (e.total && e.total > m ? e.total : m), 0);
        const bestExamPct = ex.reduce((m, x) => ((x.percent ?? 0) > m ? (x.percent ?? 0) : m), 0);
        setAchStats({
          totalHours: Math.round(st.total_sec / 3600),
          weeklyHours: dash.weekHours ?? 0,
          essayBest: best,
          examsDone: ex.filter((x) => x.status === 'done').length,
          examBestPct: Math.round(bestExamPct),
        });
      })
      .catch(() => {});
  }, [dataVersion]);

  const sisuWeightedAvg = useMemo(() => {
    const wSum = sisuWeights.LC + sisuWeights.CH + sisuWeights.CN + sisuWeights.MT + sisuWeights.RED;
    if (wSum <= 0) return 0;
    const total =
      sisuScores.LC * sisuWeights.LC +
      sisuScores.CH * sisuWeights.CH +
      sisuScores.CN * sisuWeights.CN +
      sisuScores.MT * sisuWeights.MT +
      sisuScores.RED * sisuWeights.RED;
    return Number((total / wSum).toFixed(2));
  }, [sisuScores, sisuWeights]);

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await api.post('/goals', {
      title: title.trim(),
      kind: goalKind,
      target_value: Number(target),
      current_value: 0,
      unit,
    });
    setTitle('');
    playSound('save_item');
    pushToast({ message: 'Meta adicionada!', tone: 'success' });
    bumpData();
  };

  const handleSyncAutoGoals = async () => {
    let updated = 0;
    for (const g of goals) {
      let nextVal: number | null = null;
      if (g.kind === 'weekly_hours') nextVal = Number(achStats.weeklyHours.toFixed(1));
      else if (g.kind === 'essay_score') nextVal = achStats.essayBest;
      else if (g.kind === 'exam_percent') nextVal = achStats.examBestPct;
      if (nextVal !== null && nextVal !== g.current_value) {
        await api.patch(`/goals/${g.id}`, { current_value: nextVal });
        updated++;
      }
    }
    bumpData();
    if (updated > 0) playSound('save_item');
    pushToast({
      message: updated > 0 ? `${updated} meta(s) sincronizada(s) com suas estatísticas!` : 'Metas já estão atualizadas.',
      tone: 'success',
    });
  };

  const handleUpdateCurrent = async (g: Goal, delta: number) => {
    const next = Math.max(0, g.current_value + delta);
    await api.patch(`/goals/${g.id}`, { current_value: next });
    if (next >= g.target_value && g.current_value < g.target_value) {
      playSound('task_done');
    } else {
      playSound('save_item');
    }
    bumpData();
  };

  const handleDeleteGoal = async (id: number) => {
    await api.del(`/goals/${id}`);
    bumpData();
  };

  const achievements = [
    { name: 'Primeiras 10h acumuladas', unlocked: achStats.totalHours >= 10, desc: `${achStats.totalHours}/10 horas` },
    { name: 'Maratonista 50h', unlocked: achStats.totalHours >= 50, desc: `${achStats.totalHours}/50 horas` },
    { name: 'Redação Nota 900+', unlocked: achStats.essayBest >= 900, desc: `Melhor: ${achStats.essayBest} pts` },
    { name: 'Simulados no ritmo', unlocked: achStats.examsDone >= 3, desc: `${achStats.examsDone}/3 provas concluídas` },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Goals */}
        <div className="rounded-[20px] liquid-glass p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-base font-display font-semibold">Metas Pessoais</h2>
            </div>
            <button
              type="button"
              onClick={handleSyncAutoGoals}
              className="px-3 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-semibold flex items-center gap-1"
              title="Atualiza metas de horas semanais, nota de redação e acertos automaticamente"
            >
              <RefreshCw className="w-3 h-3 text-[var(--accent)]" /> Sincronizar
            </button>
          </div>

          <form onSubmit={handleAddGoal} className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <input
                ref={goalTitleInputRef}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Nova meta (ex.: 920 na redação)"
                className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
              <LiquidSelect
                ariaLabel="Tipo de meta"
                value={goalKind}
                onChange={(v) => {
                  const k = v as Goal['kind'];
                  setGoalKind(k);
                  if (k === 'weekly_hours') { setUnit('h'); setTarget(30); }
                  else if (k === 'essay_score') { setUnit('pts'); setTarget(920); }
                  else if (k === 'exam_percent') { setUnit('%'); setTarget(80); }
                }}
                options={[
                  { value: 'custom', label: 'Personalizada' },
                  { value: 'weekly_hours', label: 'Horas/semana (auto)' },
                  { value: 'essay_score', label: 'Nota Redação (auto)' },
                  { value: 'exam_percent', label: '% Simulado (auto)' },
                ]}
                className="px-2.5 py-2 text-xs min-w-[175px]"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="number"
                value={target}
                onChange={(e) => setTarget(Number(e.target.value))}
                className="w-24 px-2.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs tabular-nums"
              />
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="un."
                className="w-20 px-2.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold ml-auto">
                Adicionar
              </button>
            </div>
          </form>

          <div className="space-y-2.5">
            {goals.map((g) => {
              const pct = g.target_value > 0 ? Math.min(100, Math.round((g.current_value / g.target_value) * 100)) : 0;
              return (
                <div key={g.id} className="rounded-xl bg-[var(--surface-2)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{g.title}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateCurrent(g, 1)}
                        className="px-2 py-0.5 rounded bg-[var(--surface-3)] text-[11px] font-semibold"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        aria-label="Remover meta"
                        onClick={() => handleDeleteGoal(g.id)}
                        className="p-1 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                    <div className="h-full bg-[var(--accent)] rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
                    <span>
                      {g.current_value} / {g.target_value} {g.unit}
                    </span>
                    <span>{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SISU Weighted Score Calculator */}
        <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calculator className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-base font-display font-semibold">Simulador de Nota SISU (Pesos)</h2>
            </div>
            <div className="text-right">
              <div className="text-2xl font-mono-tabular font-bold text-[var(--accent)]">{sisuWeightedAvg.toFixed(2)}</div>
              <div className="text-[10px] text-[var(--text-tertiary)]">Média ponderada</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-12 text-[11px] text-[var(--text-tertiary)] px-1">
              <span className="col-span-5">Prova</span>
              <span className="col-span-4">Nota</span>
              <span className="col-span-3">Peso</span>
            </div>
            {(
              [
                ['LC', 'Linguagens'],
                ['CH', 'Humanas'],
                ['CN', 'Natureza'],
                ['MT', 'Matemática'],
                ['RED', 'Redação'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="grid grid-cols-12 items-center gap-2">
                <span className="col-span-5 text-xs font-medium">{label}</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step="0.1"
                  value={sisuScores[key]}
                  onChange={(e) => setSisuScores((p) => ({ ...p, [key]: Number(e.target.value) }))}
                  className="col-span-4 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  max={10}
                  step="0.5"
                  value={sisuWeights[key]}
                  onChange={(e) => setSisuWeights((p) => ({ ...p, [key]: Number(e.target.value) }))}
                  className="col-span-3 px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Achievements */}
      <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-[var(--accent)]" />
          <h2 className="text-base font-display font-semibold">Conquistas de Consistência</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {achievements.map((a) => (
            <div
              key={a.name}
              className={`rounded-2xl p-3.5 border ${
                a.unlocked
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)] opacity-70'
              }`}
            >
              <div className="text-xs font-semibold">{a.name}</div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-1 tabular-nums">{a.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 4. BIBLIOTECA DE MATERIAIS (/biblioteca)
// ============================================================
export function LibraryPage() {
  const { pushToast, bumpData, dataVersion, playSound } = useAppStore();
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<LibraryItem['kind']>('nota');
  const [subjectId, setSubjectId] = useState<number | ''>('');
  const [urlOrPath, setUrlOrPath] = useState('');
  const [content, setContent] = useState('');
  const [search, setSearch] = useState('');
  const [filterKind, setFilterKind] = useState<string>('');
  const [filterSubjectId, setFilterSubjectId] = useState<string>('');
  const libTitleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onNewLibItem = (e: Event) => {
      const prefill = (e as CustomEvent<{ prefill?: { title?: string; subject?: { id?: number | null } } }>).detail
        ?.prefill;
      if (prefill?.title) setTitle(prefill.title);
      if (prefill?.subject?.id) setSubjectId(prefill.subject.id);
      window.setTimeout(() => libTitleInputRef.current?.focus(), 40);
    };
    window.addEventListener('enemhub:new-library-item', onNewLibItem);
    return () => window.removeEventListener('enemhub:new-library-item', onNewLibItem);
  }, []);

  useEffect(() => {
    Promise.all([api.get<LibraryItem[]>('/library'), api.get<Subject[]>('/subjects')])
      .then(([it, sub]) => {
        setItems(it);
        setSubjects(sub);
      })
      .catch(() => {});
  }, [dataVersion]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filterKind && it.kind !== filterKind) return false;
      if (filterSubjectId && String(it.subject_id || '') !== filterSubjectId) return false;
      if (q && !`${it.title} ${it.content || ''} ${it.subject_name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, filterKind, filterSubjectId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await api.post('/library', {
      title: title.trim(),
      kind,
      subject_id: subjectId ? Number(subjectId) : null,
      url_or_path: urlOrPath.trim() || null,
      content: content.trim() || null,
    });
    setTitle('');
    setUrlOrPath('');
    setContent('');
    playSound('save_item');
    pushToast({ message: 'Material adicionado à biblioteca.', tone: 'success' });
    bumpData();
  };

  const handleDelete = async (id: number) => {
    await api.del(`/library/${id}`);
    pushToast({ message: 'Item movido para a lixeira.', tone: 'info' });
    bumpData();
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleAdd}
        className="rounded-[20px] liquid-glass p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <BookMarked className="w-5 h-5 text-[var(--accent)]" />
          <h2 className="text-base font-display font-semibold">Biblioteca de Resumos, Fórmulas e Links</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            ref={libTitleInputRef}
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título do material"
            className="px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
          />
          <LiquidSelect
            ariaLabel="Tipo de material"
            value={kind}
            onChange={(v) => setKind(v as LibraryItem['kind'])}
            options={[
              { value: 'nota', label: 'Nota / Fórmula' },
              { value: 'resumo', label: 'Resumo' },
              { value: 'link', label: 'Link externo' },
              { value: 'pdf', label: 'Referência PDF' },
            ]}
            className="w-full"
          />
          <LiquidSelect
            ariaLabel="Matéria do material"
            value={subjectId}
            onChange={(v) => setSubjectId(v ? Number(v) : '')}
            options={[
              { value: '', label: 'Todas as matérias' },
              ...subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color })),
            ]}
            className="w-full"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={urlOrPath}
            onChange={(e) => setUrlOrPath(e.target.value)}
            placeholder="URL ou caminho local (opcional)"
            className="px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
          />
          <input
            type="text"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Conteúdo / anotação rápida"
            className="px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
          />
        </div>
        <div className="flex justify-end">
          <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
            Salvar material
          </button>
        </div>
      </form>

      {/* Search and filter bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar material na biblioteca..."
            className="w-full pl-9 pr-3 py-2 rounded-full liquid-glass text-xs"
          />
        </div>
        <LiquidSelect
          ariaLabel="Filtrar tipo de material"
          compact
          value={filterKind}
          onChange={(v) => setFilterKind(v)}
          options={[
            { value: '', label: 'Todos os tipos' },
            { value: 'nota', label: 'Nota / Fórmula' },
            { value: 'resumo', label: 'Resumo' },
            { value: 'link', label: 'Link' },
            { value: 'pdf', label: 'PDF' },
          ]}
        />
        <LiquidSelect
          ariaLabel="Filtrar por matéria"
          compact
          value={filterSubjectId}
          onChange={(v) => setFilterSubjectId(v)}
          options={[
            { value: '', label: 'Todas as matérias' },
            ...subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color })),
          ]}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {filteredItems.length === 0 ? (
          <div className="col-span-full rounded-[20px] liquid-glass p-8 text-center text-xs text-[var(--text-secondary)]">
            Nenhum material encontrado.
          </div>
        ) : (
          filteredItems.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl liquid-glass p-4 flex items-start justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-tertiary)]">
                  <span className="uppercase font-semibold text-[var(--accent)]">{item.kind}</span>
                  {item.subject_name && <span>· {item.subject_name}</span>}
                </div>
                <div className="text-sm font-semibold">{item.title}</div>
                {item.content && <p className="text-xs text-[var(--text-secondary)]">{item.content}</p>}
                {item.url_or_path && (
                  <a
                    href={item.url_or_path}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline pt-1"
                  >
                    Abrir recurso <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <button
                type="button"
                aria-label="Excluir item"
                onClick={() => handleDelete(item.id)}
                className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ============================================================
// 5. LIXEIRA 30 DIAS (/lixeira)
// ============================================================
interface TrashItem {
  entity: string;
  typeLabel: string;
  id: number;
  title: string;
  deleted_at: number;
}

export function TrashPage() {
  const { pushToast, bumpData, dataVersion } = useAppStore();
  const [items, setItems] = useState<TrashItem[]>([]);

  useEffect(() => {
    api
      .get<TrashItem[]>('/trash')
      .then(setItems)
      .catch(() => {});
  }, [dataVersion]);

  const handleRestore = async (item: TrashItem) => {
    await api.post(`/trash/${item.entity}/${item.id}/restore`);
    pushToast({ message: `${item.typeLabel} "${item.title}" restaurado(a).`, tone: 'success' });
    bumpData();
  };

  const handlePurge = async (item: TrashItem) => {
    await api.del(`/trash/${item.entity}/${item.id}`);
    pushToast({ message: `${item.typeLabel} removido(a) permanentemente.`, tone: 'info' });
    bumpData();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5">
        <h2 className="text-base font-display font-semibold">Lixeira (retenção de 30 dias)</h2>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Itens excluídos permanecem aqui por 30 dias antes da remoção definitiva.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-10 text-center text-sm text-[var(--text-secondary)]">
          A lixeira está vazia.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((it) => (
            <div
              key={`${it.entity}-${it.id}`}
              className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs text-[var(--accent)] font-semibold">{it.typeLabel}</div>
                <div className="text-sm font-medium">{it.title}</div>
                <div className="text-[11px] text-[var(--text-tertiary)]">
                  Excluído em {new Date(it.deleted_at).toLocaleString('pt-BR')}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRestore(it)}
                  className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                </button>
                <button
                  type="button"
                  onClick={() => handlePurge(it)}
                  className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] text-xs text-[var(--semantic-error)] font-medium"
                >
                  Excluir definitivamente
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// 6. AJUSTES (/ajustes)
// ============================================================
export function SettingsPage() {
  const {
    route,
    navigate,
    settings,
    activeCycle,
    theme,
    setTheme,
    updateSettings,
    setDockCustomizerOpen,
    refreshMeta,
    refreshBackupStatus,
    pushToast,
    bumpData,
    dataVersion,
    playSound,
  } = useAppStore();

  const resolveEditableStudentName = (raw: unknown) => {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.toLowerCase() === 'estudante enem') return '';
    return trimmed;
  };

  const [studentName, setStudentName] = useState(() => resolveEditableStudentName(settings.studentName));
  const [rolloverHour, setRolloverHour] = useState(Number(settings.rolloverHour ?? 5));
  const [weeklyGoalHours, setWeeklyGoalHours] = useState(Number(settings.weeklyGoalHours ?? 30));
  const [dailyGoalHours, setDailyGoalHours] = useState(Number(settings.dailyGoalHours ?? 4));
  const [minStreakMinutes, setMinStreakMinutes] = useState(Number(settings.minStreakMinutes ?? 15));
  const [accentColor, setAccentColor] = useState<string>(String(settings.accentColor || '#EA6A12'));
  const [glassTransparency, setGlassTransparency] = useState<number>(Number(settings.glassTransparency ?? 72));
  const [dockScrollMode, setDockScrollMode] = useState<DockScrollMode>(
    normalizeDockScrollMode(settings.dockScrollMode)
  );
  const [dateHeaderFormat, setDateHeaderFormat] = useState<string>(
    String(settings.dateHeaderFormat || DEFAULT_DATE_HEADER_FORMAT)
  );
  const [dateHeaderCustom, setDateHeaderCustom] = useState<string>(String(settings.dateHeaderCustom || ''));
  const [dateHeaderCase, setDateHeaderCase] = useState<DateHeaderCase>(
    settings.dateHeaderCase === 'upper' || settings.dateHeaderCase === 'lower' ? settings.dateHeaderCase : 'title'
  );
  const [dateHeaderAbbrDot, setDateHeaderAbbrDot] = useState<boolean>(Boolean(settings.dateHeaderAbbrDot));
  const [dateFormatsOpen, setDateFormatsOpen] = useState(false);
  const [highlightedSection, setHighlightedSection] = useState<string | null>(null);
  const customDateInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultTimerMode, setDefaultTimerMode] = useState<'stopwatch' | 'pomodoro'>(
    settings.defaultTimerMode === 'pomodoro' ? 'pomodoro' : 'stopwatch'
  );
  const [timerSoundEnabled, setTimerSoundEnabled] = useState<boolean>(settings.timerSoundEnabled !== false);
  const [showTimerStudicon, setShowTimerStudicon] = useState<boolean>(settings.showTimerStudicon !== false);
  const [readingCountsTowardStudyGoal, setReadingCountsTowardStudyGoal] = useState<boolean>(
    settings.readingCountsTowardStudyGoal !== false
  );
  const [ignoreLeisureNightReading, setIgnoreLeisureNightReading] = useState<boolean>(
    Boolean(settings.ignoreLeisureNightReading)
  );
  const [masteryMode, setMasteryMode] = useState<'automatico' | 'manual'>(
    settings.masteryMode === 'manual' ? 'manual' : 'automatico'
  );
  const [pomodoroFocusMin, setPomodoroFocusMin] = useState(Number(settings.pomodoroFocusMin ?? DEFAULT_POMODORO_CONFIG.focusMin));
  const [pomodoroShortBreakMin, setPomodoroShortBreakMin] = useState(
    Number(settings.pomodoroShortBreakMin ?? DEFAULT_POMODORO_CONFIG.shortBreakMin)
  );
  const [pomodoroLongBreakMin, setPomodoroLongBreakMin] = useState(
    Number(settings.pomodoroLongBreakMin ?? DEFAULT_POMODORO_CONFIG.longBreakMin)
  );
  const [pomodoroCyclesBeforeLong, setPomodoroCyclesBeforeLong] = useState(
    Number(settings.pomodoroCyclesBeforeLong ?? DEFAULT_POMODORO_CONFIG.cyclesBeforeLong)
  );
  const [examTimerConfig, setExamTimerConfig] = useState<ExamTimerConfig>(() =>
    normalizeExamTimerConfig(settings.examTimerConfig)
  );
  const [customExamSessions, setCustomExamSessions] = useState<ExamSession[]>([]);

  const [backupDir, setBackupDir] = useState(String(settings.backupDir || 'Backups ENEM'));
  const [backupFrequencyDays, setBackupFrequencyDays] = useState(Number(settings.backupFrequencyDays ?? 7));
  const [backupVolumeThreshold, setBackupVolumeThreshold] = useState(Number(settings.backupVolumeThreshold ?? 30));

  const [cycleName, setCycleName] = useState(activeCycle?.name || 'ENEM 2027');
  const [enemDay1, setEnemDay1] = useState(activeCycle?.enem_day1 || '');
  const [enemDay2, setEnemDay2] = useState(activeCycle?.enem_day2 || '');
  const [confirmReset, setConfirmReset] = useState(false);

  // Two-step wipe confirmation preserving backups
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [wipeStep, setWipeStep] = useState<1 | 2>(1);
  const [wipeAck, setWipeAck] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [wipingData, setWipingData] = useState(false);

  const sectionParam = useMemo(() => {
    const qIdx = route.indexOf('?');
    if (qIdx < 0) return null;
    return new URLSearchParams(route.slice(qIdx + 1)).get('section');
  }, [route]);

  useEffect(() => {
    if (!sectionParam) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(sectionParam);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setHighlightedSection(sectionParam);
        window.setTimeout(() => setHighlightedSection(null), 1300);
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [sectionParam]);

  useEffect(() => {
    setStudentName(resolveEditableStudentName(settings.studentName));
    setRolloverHour(Number(settings.rolloverHour ?? 5));
    setWeeklyGoalHours(Number(settings.weeklyGoalHours ?? 30));
    setDailyGoalHours(Number(settings.dailyGoalHours ?? 4));
    setMinStreakMinutes(Number(settings.minStreakMinutes ?? 15));
    setAccentColor(String(settings.accentColor || (theme === 'light' ? '#EA6A12' : '#FF7A1F')));
    setGlassTransparency(Number(settings.glassTransparency ?? 72));
    setDockScrollMode(normalizeDockScrollMode(settings.dockScrollMode));
    setDateHeaderFormat(String(settings.dateHeaderFormat || DEFAULT_DATE_HEADER_FORMAT));
    setDateHeaderCustom(String(settings.dateHeaderCustom || ''));
    setDateHeaderCase(
      settings.dateHeaderCase === 'upper' || settings.dateHeaderCase === 'lower' ? settings.dateHeaderCase : 'title'
    );
    setDateHeaderAbbrDot(Boolean(settings.dateHeaderAbbrDot));
    setDefaultTimerMode(settings.defaultTimerMode === 'pomodoro' ? 'pomodoro' : 'stopwatch');
    setTimerSoundEnabled(settings.timerSoundEnabled !== false);
    setShowTimerStudicon(settings.showTimerStudicon !== false);
    setReadingCountsTowardStudyGoal(settings.readingCountsTowardStudyGoal !== false);
    setIgnoreLeisureNightReading(Boolean(settings.ignoreLeisureNightReading));
    setMasteryMode(settings.masteryMode === 'manual' ? 'manual' : 'automatico');
    setPomodoroFocusMin(Number(settings.pomodoroFocusMin ?? DEFAULT_POMODORO_CONFIG.focusMin));
    setPomodoroShortBreakMin(Number(settings.pomodoroShortBreakMin ?? DEFAULT_POMODORO_CONFIG.shortBreakMin));
    setPomodoroLongBreakMin(Number(settings.pomodoroLongBreakMin ?? DEFAULT_POMODORO_CONFIG.longBreakMin));
    setPomodoroCyclesBeforeLong(Number(settings.pomodoroCyclesBeforeLong ?? DEFAULT_POMODORO_CONFIG.cyclesBeforeLong));
    setExamTimerConfig(normalizeExamTimerConfig(settings.examTimerConfig));
    setBackupDir(String(settings.backupDir || 'Backups ENEM'));
    setBackupFrequencyDays(Number(settings.backupFrequencyDays ?? 7));
    setBackupVolumeThreshold(Number(settings.backupVolumeThreshold ?? 30));
  }, [settings, theme]);

  useEffect(() => {
    api
      .get<ExamSession[]>('/exam-sessions')
      .then((list) => {
        setCustomExamSessions(list.filter((s) => s.kind === 'custom' && !s.deleted_at));
      })
      .catch(() => {});
  }, [dataVersion]);

  useEffect(() => {
    if (activeCycle) {
      setCycleName(activeCycle.name);
      setEnemDay1(activeCycle.enem_day1);
      setEnemDay2(activeCycle.enem_day2);
    }
  }, [activeCycle]);

  const previewDateIso = useMemo(
    () => computeStudyDay(Date.now(), Number(rolloverHour ?? 5)),
    [rolloverHour]
  );

  const unknownCustomTokens = useMemo(
    () => findUnknownDateTokens(dateHeaderCustom),
    [dateHeaderCustom]
  );

  const selectedDatePreset = useMemo(
    () => DATE_FORMAT_PRESETS.find((p) => p.id === dateHeaderFormat) ?? DATE_FORMAT_PRESETS[0],
    [dateHeaderFormat]
  );

  const selectedDatePreview = useMemo(
    () =>
      formatHeaderDate(previewDateIso, {
        dateHeaderFormat,
        dateHeaderCustom,
        dateHeaderCase,
        dateHeaderAbbrDot,
      }),
    [previewDateIso, dateHeaderFormat, dateHeaderCustom, dateHeaderCase, dateHeaderAbbrDot]
  );

  const handleDateFormatSelect = async (presetId: string) => {
    setDateHeaderFormat(presetId);
    setDateFormatsOpen(false);
    await updateSettings({ dateHeaderFormat: presetId });
  };

  const handleDateCaseSelect = async (nextCase: DateHeaderCase) => {
    setDateHeaderCase(nextCase);
    await updateSettings({ dateHeaderCase: nextCase });
  };

  const handleDateAbbrDotToggle = async (nextVal: boolean) => {
    setDateHeaderAbbrDot(nextVal);
    await updateSettings({ dateHeaderAbbrDot: nextVal });
  };

  const handleCustomDatePatternChange = async (nextVal: string) => {
    setDateHeaderCustom(nextVal);
    setDateHeaderFormat('personalizado');
    await updateSettings({ dateHeaderFormat: 'personalizado', dateHeaderCustom: nextVal });
  };

  const handleInsertDateToken = (token: string) => {
    const input = customDateInputRef.current;
    const start = input?.selectionStart ?? dateHeaderCustom.length;
    const end = input?.selectionEnd ?? dateHeaderCustom.length;
    const nextVal = dateHeaderCustom.slice(0, start) + token + dateHeaderCustom.slice(end);
    void handleCustomDatePatternChange(nextVal);
    window.setTimeout(() => {
      if (customDateInputRef.current) {
        const pos = start + token.length;
        customDateInputRef.current.focus();
        customDateInputRef.current.setSelectionRange(pos, pos);
      }
    }, 0);
  };

  const sectionHighlightClass = (id: string) =>
    highlightedSection === id
      ? 'ring-2 ring-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft)] transition-all duration-500'
      : 'transition-all duration-500';

  const handleAccentLive = async (hex: string | null) => {
    setAccentColor(hex || '#EA6A12');
    await updateSettings({ accentColor: hex });
  };

  const handleGlassLive = async (val: number) => {
    setGlassTransparency(val);
    await updateSettings({ glassTransparency: val });
  };

  const handleDockScrollModeLive = async (mode: DockScrollMode) => {
    setDockScrollMode(mode);
    await updateSettings({ dockScrollMode: mode });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateSettings({
        studentName: studentName.trim(),
        rolloverHour: Number(rolloverHour),
        weeklyGoalHours: Number(weeklyGoalHours),
        dailyGoalHours: Number(dailyGoalHours),
        minStreakMinutes: Number(minStreakMinutes),
        accentColor,
        glassTransparency: Number(glassTransparency),
        dockScrollMode,
        dateHeaderFormat,
        dateHeaderCustom,
        dateHeaderCase,
        dateHeaderAbbrDot,
        defaultTimerMode,
        timerSoundEnabled,
        showTimerStudicon,
        readingCountsTowardStudyGoal,
        ignoreLeisureNightReading,
        masteryMode,
        pomodoroFocusMin: Number(pomodoroFocusMin),
        pomodoroShortBreakMin: Number(pomodoroShortBreakMin),
        pomodoroLongBreakMin: Number(pomodoroLongBreakMin),
        pomodoroCyclesBeforeLong: Number(pomodoroCyclesBeforeLong),
        examTimerConfig,
        backupDir: backupDir.trim() || 'Backups ENEM',
        backupFrequencyDays: Number(backupFrequencyDays),
        backupVolumeThreshold: Number(backupVolumeThreshold),
      });
      if (activeCycle) {
        await api.patch(`/cycles/${activeCycle.id}`, {
          name: cycleName.trim() || activeCycle.name,
          enem_day1: enemDay1,
          enem_day2: enemDay2,
        });
      }
      await refreshMeta();
      await refreshBackupStatus();
      bumpData();
      playSound('save_item');
      pushToast({ message: 'Configurações salvas com sucesso.', tone: 'success' });
    } catch (err) {
      pushToast({ message: err instanceof ApiError ? err.message : 'Erro ao salvar ajustes.', tone: 'error' });
    }
  };

  const handleSeedDemo = async () => {
    await api.post('/demo/seed');
    await refreshMeta();
    bumpData();
    pushToast({ message: 'Dados de demonstração restaurados.', tone: 'success' });
  };

  const handleResetAll = async () => {
    await api.post('/demo/reset');
    setConfirmReset(false);
    await refreshMeta();
    await refreshBackupStatus();
    bumpData();
    pushToast({ message: 'Sistema zerado mantendo um backup automático prévio.', tone: 'warning' });
  };

  const openWipeModal = () => {
    setWipeStep(1);
    setWipeAck(false);
    setWipeConfirmText('');
    setWipeModalOpen(true);
  };

  const handleWipeAllData = async () => {
    if (wipeConfirmText.trim() !== 'APAGAR DADOS') return;
    setWipingData(true);
    try {
      const res = await api.post<{ ok: boolean; preservedBackups: number }>('/data/wipe', {
        confirmation: wipeConfirmText.trim(),
      });
      setWipeModalOpen(false);
      await refreshMeta();
      await refreshBackupStatus();
      bumpData();
      pushToast({
        message: `Todos os dados foram apagados. ${res.preservedBackups} backup(s) preservado(s).`,
        tone: 'warning',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao apagar dados.',
        tone: 'error',
      });
    } finally {
      setWipingData(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Perfil, Conta e Dispositivos Conectados */}
      <AccountAndSessionsCard highlightClass={sectionHighlightClass('perfil-conta')} />

      {/* Data da Saudação */}
      <div
        id="data-saudacao"
        className={`rounded-[22px] liquid-glass p-5 space-y-5 scroll-mt-24 ${sectionHighlightClass('data-saudacao')}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CalendarDays className="w-5 h-5 text-[var(--accent)] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-display font-semibold">Data da Saudação (Início)</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Escolha como a data aparece acima da frase de saudação na página inicial ou personalize livremente.
              </p>
            </div>
          </div>

          {sectionParam === 'data-saudacao' && (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Voltar ao Início
            </button>
          )}
        </div>

        {/* Live Pill Preview */}
        <div className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs font-medium text-[var(--text-secondary)]">Prévia ao vivo no topo do Início</span>
          <div className="inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-full liquid-glass border border-[var(--border-hairline)] text-[13px] md:text-sm font-semibold tracking-[0.04em] text-[var(--text-primary)] self-start sm:self-auto leading-none">
            <CalendarDays className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="leading-none">{selectedDatePreview}</span>
          </div>
        </div>

        {/* Collapsible Dropdown Selector for 25 Presets */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setDateFormatsOpen((v) => !v)}
            aria-expanded={dateFormatsOpen}
            className="w-full rounded-2xl bg-[var(--surface-2)]/75 hover:bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)]/50 px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)] flex flex-wrap items-center gap-2">
                <span>Formato da data</span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-semibold">
                  {selectedDatePreview}
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] truncate mt-0.5">
                {selectedDatePreset.label} · Clique para {dateFormatsOpen ? 'ocultar' : 'escolher entre'} {DATE_FORMAT_PRESETS.length} formatos
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[var(--text-secondary)] shrink-0 transition-transform duration-200 ${
                dateFormatsOpen ? 'rotate-180 text-[var(--accent)]' : ''
              }`}
            />
          </button>

          <AnimatePresence initial={false}>
            {dateFormatsOpen && (
              <motion.div
                key="date-presets-dropdown"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="rounded-2xl bg-[var(--surface-2)]/40 border border-[var(--border-hairline)] p-3 max-h-[340px] overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DATE_FORMAT_PRESETS.map((preset) => {
                    const active = dateHeaderFormat === preset.id;
                    const previewText = preset.isCustom
                      ? 'Criar padrão próprio…'
                      : formatHeaderDate(previewDateIso, {
                          dateHeaderFormat: preset.id,
                          dateHeaderCase,
                          dateHeaderAbbrDot,
                        });
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => void handleDateFormatSelect(preset.id)}
                        className={`text-left px-3 py-2.5 rounded-2xl border transition-all ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                            : 'bg-[var(--surface-2)]/60 border-[var(--border-hairline)] hover:border-[var(--accent)]/50'
                        }`}
                      >
                        <div className="text-xs font-semibold truncate">{previewText}</div>
                        <div className="text-[11px] text-[var(--text-tertiary)] truncate mt-0.5">{preset.label}</div>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Custom Pattern Editor */}
        {dateHeaderFormat === 'personalizado' && (
          <div className="rounded-2xl bg-[var(--surface-2)]/80 border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[var(--text-primary)]">
                Padrão personalizado (tokens entre chaves)
              </label>
              <span className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                Resultado:{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatHeaderDate(previewDateIso, {
                    dateHeaderFormat: 'personalizado',
                    dateHeaderCustom,
                    dateHeaderCase,
                    dateHeaderAbbrDot,
                  })}
                </strong>
              </span>
            </div>

            <input
              ref={customDateInputRef}
              type="text"
              value={dateHeaderCustom}
              onChange={(e) => void handleCustomDatePatternChange(e.target.value)}
              placeholder="Ex.: {dddd}, {D} de {MMMM} de {YYYY}"
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-sm font-mono"
            />

            {unknownCustomTokens.length > 0 && (
              <p className="text-xs text-[var(--semantic-warning)]">
                Tokens desconhecidos ignorados: {unknownCustomTokens.join(', ')}. Use os blocos abaixo ou consulte os exemplos.
              </p>
            )}

            <div className="flex flex-wrap gap-1.5">
              {DATE_TOKENS.map((t) => (
                <button
                  key={t.token}
                  type="button"
                  onClick={() => handleInsertDateToken(t.token)}
                  title={`${t.label} (ex.: ${t.example})`}
                  className="px-2 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-mono inline-flex items-center gap-1"
                >
                  <span className="text-[var(--accent)] font-semibold">{t.token}</span>
                  <span className="text-[var(--text-tertiary)] font-sans">{t.example}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Case & Abbreviation Dot Options */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Capitalização:</span>
            <div className="inline-flex rounded-full bg-[var(--surface-2)] p-1 border border-[var(--border-hairline)]">
              <SegmentedPills
                groupId="settings-date-header-case"
                value={dateHeaderCase}
                onChange={(c) => void handleDateCaseSelect(c as DateHeaderCase)}
                buttonClassName="px-3 py-1 text-[11px] font-medium"
                options={[
                  { value: 'title', label: 'Capitalizada' },
                  { value: 'upper', label: 'MAIÚSCULAS' },
                  { value: 'lower', label: 'minúsculas' },
                ]}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dateHeaderAbbrDot}
              onChange={(e) => void handleDateAbbrDotToggle(e.target.checked)}
              className="accent-[var(--accent)] w-4 h-4"
            />
            <span>Ponto nas abreviações (sex. · nov.)</span>
          </label>
        </div>
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-5">
        {/* Appearance: Theme + Accent RGB + Liquid Glass Transparency */}
        <div
          id="aparencia"
          className={`rounded-[20px] liquid-glass p-5 space-y-5 scroll-mt-24 ${sectionHighlightClass('aparencia')}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-base font-display font-semibold">Aparência, Cor Principal & Liquid Glass</h2>
            </div>
            <button
              type="button"
              onClick={() => handleAccentLive(null)}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              Restaurar laranja padrão
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-4">
              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-2">Modo de cor</span>
                <div className="inline-flex rounded-full bg-[var(--surface-2)] p-1 border border-[var(--border-hairline)]">
                  <SegmentedPills
                    groupId="settings-theme-mode"
                    value={theme}
                    onChange={(id) => setTheme(id as ThemeMode)}
                    buttonClassName="px-3.5 py-1.5 font-medium"
                    options={[
                      { id: 'dark', label: 'Escuro', icon: <Moon className="w-3.5 h-3.5" /> },
                      { id: 'light', label: 'Claro', icon: <Sun className="w-3.5 h-3.5" /> },
                      { id: 'auto', label: 'Automático', icon: <Monitor className="w-3.5 h-3.5" /> },
                    ].map((o) => ({ value: o.id, label: o.label, icon: o.icon }))}
                  />
                </div>
              </div>

              <div>
                <ColorPicker
                  label="Cor principal do tema (Presets + RGB)"
                  value={accentColor}
                  onChange={(hex) => handleAccentLive(hex)}
                  presets={ACCENT_COLOR_PRESETS.map((p) => p.hex)}
                />
              </div>
            </div>

            <div className="space-y-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-[var(--accent)]" /> Transparência (Liquid Glass ↔ Fumê Opaco)
                </span>
                <span className="text-xs font-mono-tabular font-bold text-[var(--accent)]">{glassTransparency}%</span>
              </div>
              <input
                type="range"
                aria-label="Nível de transparência Liquid Glass"
                min={0}
                max={100}
                step={2}
                value={glassTransparency}
                onChange={(e) => handleGlassLive(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)]">
                <span>0% Fumê opaco</span>
                <span>50% Equilibrado</span>
                <span>100% Liquid Glass</span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  ['Fumê Opaco', 10],
                  ['Equilibrado', 60],
                  ['Liquid Glass', 88],
                ].map(([lbl, pct]) => (
                  <button
                    key={String(lbl)}
                    type="button"
                    onClick={() => handleGlassLive(Number(pct))}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                      Math.abs(glassTransparency - Number(pct)) <= 6
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-1)]'
                    }`}
                  >
                    {lbl} ({pct}%)
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold">Barra de Acesso Rápido (PC e Celular)</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Adicione até {MAX_QUICK_DOCK_ITEMS} atalhos usando toda a largura do monitor, renomeie e organize a ordem da barra inferior.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDockCustomizerOpen(true)}
                className="px-4 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold flex items-center gap-1.5"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[var(--accent)]" /> Editar barra rápida
              </button>
            </div>

            <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold">Comportamento das barras superior e inferior ao rolar</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {dockScrollMode === 'static' && 'Fixa: as barras permanecem sempre visíveis no tamanho completo.'}
                  {dockScrollMode === 'hide' && 'Ocultar ao rolar: ambas recolhem suavemente ao descer e retornam com efeito iOS ao subir.'}
                  {dockScrollMode === 'compact' &&
                    'Compactar ao rolar: encolhem em pílulas compactas ao descer; toque em qualquer uma para expandir e role para recolher de novo.'}
                </div>
              </div>
              <div className="inline-flex rounded-full bg-[var(--surface-1)] p-1 border border-[var(--border-hairline)] self-start md:self-center overflow-x-auto max-w-full">
                <SegmentedPills
                  groupId="settings-dock-scroll-mode"
                  value={dockScrollMode}
                  onChange={(m) => handleDockScrollModeLive(m as DockScrollMode)}
                  buttonClassName="px-3 py-1.5 font-medium"
                  options={[
                    { value: 'static', label: 'Fixa' },
                    { value: 'hide', label: 'Ocultar ao rolar' },
                    { value: 'compact', label: 'Compactar ao rolar' },
                  ]}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Study & General Preferences */}
        <div
          id="perfil"
          className={`rounded-[20px] liquid-glass p-5 space-y-4 scroll-mt-24 ${sectionHighlightClass('perfil')} ${sectionHighlightClass('metas-horas')}`}
        >
          <span id="metas-horas" className="scroll-mt-24 block h-0 w-0" aria-hidden="true" />
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-base font-display font-semibold">Preferências Gerais & Metas de Estudo</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="settings-student-name" className="block text-xs font-medium text-[var(--text-secondary)]">
                  Seu nome (opcional)
                </label>
                {studentName.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      setStudentName('');
                      await updateSettings({ studentName: '' });
                      pushToast({ message: 'Nome deixado em branco nas saudações.', tone: 'info' });
                    }}
                    className="text-[11px] font-medium text-[var(--text-tertiary)] hover:text-[var(--accent)] transition-colors"
                  >
                    Limpar
                  </button>
                )}
              </div>
              <input
                id="settings-student-name"
                type="text"
                maxLength={60}
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="Deixe em branco se preferir"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              />
              <p className="text-[11px] text-[var(--text-tertiary)] mt-1">
                Exibido nas saudações da tela inicial. Deixe vazio se preferir não mostrar nome.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Virada do dia</label>
              <LiquidSelect
                ariaLabel="Virada do dia"
                value={rolloverHour}
                onChange={(v) => setRolloverHour(Number(v))}
                options={[0, 3, 4, 5, 6].map((h) => ({
                  value: h,
                  label: `${String(h).padStart(2, '0')}:00`,
                }))}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Meta diária (h)</label>
              <input
                type="number"
                min={1}
                max={16}
                step="0.5"
                value={dailyGoalHours}
                onChange={(e) => setDailyGoalHours(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Meta semanal (h)</label>
              <input
                type="number"
                min={1}
                max={120}
                value={weeklyGoalHours}
                onChange={(e) => setWeeklyGoalHours(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Mínimo para sequência (min)</label>
              <input
                type="number"
                min={1}
                max={180}
                value={minStreakMinutes}
                onChange={(e) => setMinStreakMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Modo padrão do Timer</label>
              <LiquidSelect
                ariaLabel="Modo padrão do Timer"
                value={defaultTimerMode}
                onChange={(v) => setDefaultTimerMode(v as 'stopwatch' | 'pomodoro')}
                options={[
                  { value: 'stopwatch', label: 'Cronômetro livre' },
                  { value: 'pomodoro', label: 'Pomodoro em ciclos' },
                ]}
                className="w-full"
              />
            </div>
            <div className="flex items-end justify-between gap-2 pb-1.5">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={timerSoundEnabled}
                  onChange={(e) => setTimerSoundEnabled(e.target.checked)}
                  className="accent-[var(--accent)] w-4 h-4"
                />
                <Volume2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span>Efeitos sonoros do sistema</span>
              </label>
              <button
                type="button"
                onClick={() => playSoundEffect('hour_milestone')}
                className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-[11px] font-medium hover:border-[var(--accent)] whitespace-nowrap shrink-0"
              >
                Testar som
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)]/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={readingCountsTowardStudyGoal}
                onChange={(e) => setReadingCountsTowardStudyGoal(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
              />
              <span className="inline-flex flex-col">
                <span className="font-medium inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" /> Contabilizar tempo de leitura nas metas diárias e sequência
                </span>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Inclui sessões de leitura de livros no total de horas de estudo do dia/semana.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ignoreLeisureNightReading}
                onChange={(e) => setIgnoreLeisureNightReading(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
              />
              <span className="inline-flex flex-col">
                <span className="font-medium">Ignorar leitura de lazer após 22h no cálculo de sono e madrugada</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Evita penalizar seu índice de prontidão no Rendimento ao ler por lazer antes de dormir.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showTimerStudicon}
                onChange={(e) => setShowTimerStudicon(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)] w-4 h-4 shrink-0"
              />
              <span className="inline-flex flex-col">
                <span className="font-medium">Mostrar ícone de estudo (Studicon) na tela do Timer</span>
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Exibe ou oculta a ilustração evolutiva ao lado do cronômetro principal.
                </span>
              </span>
            </label>
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)]/60 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold">Cálculo de domínio dos conteúdos</div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                Automático combina acertos em questões, decaimento temporal e erros ativos. Manual usa sua marcação livre no edital.
              </div>
            </div>
            <div className="p-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
              <SegmentedPills
                groupId="settings-mastery-mode"
                value={masteryMode}
                onChange={(v) => setMasteryMode(v as 'automatico' | 'manual')}
                buttonClassName="px-3 py-1"
                options={[
                  { value: 'automatico' as const, label: 'Automático (Bayes + retenção)' },
                  { value: 'manual' as const, label: 'Manual (marcação livre)' },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Pomodoro Custom Settings */}
        <div
          id="pomodoro"
          className={`rounded-[20px] liquid-glass p-5 space-y-3 scroll-mt-24 ${sectionHighlightClass('pomodoro')}`}
        >
          <div className="flex items-center gap-2">
            <Hourglass className="w-5 h-5 text-[var(--accent)]" />
            <h3 className="text-sm font-display font-semibold">Ciclos Pomodoro Personalizados</h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Foco (min)</label>
              <input
                type="number"
                min={5}
                max={180}
                value={pomodoroFocusMin}
                onChange={(e) => setPomodoroFocusMin(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Pausa curta (min)</label>
              <input
                type="number"
                min={1}
                max={60}
                value={pomodoroShortBreakMin}
                onChange={(e) => setPomodoroShortBreakMin(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Pausa longa (min)</label>
              <input
                type="number"
                min={5}
                max={90}
                value={pomodoroLongBreakMin}
                onChange={(e) => setPomodoroLongBreakMin(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Ciclos até pausa longa</label>
              <input
                type="number"
                min={1}
                max={10}
                value={pomodoroCyclesBeforeLong}
                onChange={(e) => setPomodoroCyclesBeforeLong(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Configurable Exam Chronometers */}
        <div
          id="cronometros-provas"
          className={`rounded-[20px] liquid-glass p-5 space-y-4 scroll-mt-24 ${sectionHighlightClass('cronometros-provas')}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <Clock className="w-5 h-5 text-[var(--accent)] mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-display font-semibold">
                  Cronômetros de Simulados e Provas Anteriores
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Defina a duração padrão (horas e minutos) de cada prova. Novas sessões de simulados aparecem aqui automaticamente.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExamTimerConfig({ ...DEFAULT_EXAM_TIMER_CONFIG, customSessionMinutes: {} })}
              className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Restaurar padrões oficiais
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {([
              ['enemDay1Min', 'ENEM — 1º Dia (LC + CH + Redação)'],
              ['enemDay2Min', 'ENEM — 2º Dia (CN + MT)'],
              ['enemCustomMin', 'Simulados ENEM / Gerais (padrão)'],
              ['unirvMin', 'UniRV Medicina'],
              ['ufgMatutinoMin', 'UFG — Matutino (Linguagens + Redação)'],
              ['ufgVespertinoMin', 'UFG — Vespertino (Objetiva)'],
              ['ufgCompletoMin', 'UFG — Prova Completa / Simulado'],
              ['fuvestFase1Min', 'FUVEST — 1ª Fase (5h padrão)'],
              ['fuvestFase2Min', 'FUVEST — 2ª Fase Dia 1 / Dia 2 (4h padrão)'],
            ] as Array<[Exclude<keyof ExamTimerConfig, 'customSessionMinutes'>, string]>).map(([fieldKey, label]) => {
              const totalMin = examTimerConfig[fieldKey];
              const { hours, minutes } = splitMinutesToHM(totalMin);
              const updateFieldHM = (nextH: number, nextM: number) => {
                const hClamped = Math.max(0, Math.min(23, Number.isFinite(nextH) ? Math.round(nextH) : 0));
                const mClamped = Math.max(0, Math.min(59, Number.isFinite(nextM) ? Math.round(nextM) : 0));
                const nextTotal = Math.max(10, Math.min(1440, hClamped * 60 + mClamped));
                setExamTimerConfig((prev) => ({ ...prev, [fieldKey]: nextTotal }));
              };
              return (
                <div
                  key={fieldKey}
                  className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{label}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--accent)] font-semibold whitespace-nowrap">
                      {formatMinutesCompact(totalMin)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={hours}
                        onChange={(e) => updateFieldHM(Number(e.target.value), minutes)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                      />
                      <span className="text-[var(--text-tertiary)] shrink-0">h</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="number"
                        min={0}
                        max={59}
                        step={5}
                        value={minutes}
                        onChange={(e) => updateFieldHM(hours, Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                      />
                      <span className="text-[var(--text-tertiary)] shrink-0">min</span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          {customExamSessions.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-hairline)]/60 space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                Sessões personalizadas de Simulados ({customExamSessions.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {customExamSessions.map((sess) => {
                  const key = String(sess.id);
                  const overrideMin = examTimerConfig.customSessionMinutes[key];
                  const effectiveMin = overrideMin ?? examTimerConfig.enemCustomMin;
                  const { hours, minutes } = splitMinutesToHM(effectiveMin);
                  const updateSessionHM = (nextH: number, nextM: number) => {
                    const hClamped = Math.max(0, Math.min(23, Number.isFinite(nextH) ? Math.round(nextH) : 0));
                    const mClamped = Math.max(0, Math.min(59, Number.isFinite(nextM) ? Math.round(nextM) : 0));
                    const nextTotal = Math.max(10, Math.min(1440, hClamped * 60 + mClamped));
                    setExamTimerConfig((prev) => ({
                      ...prev,
                      customSessionMinutes: { ...prev.customSessionMinutes, [key]: nextTotal },
                    }));
                  };
                  const clearOverride = () => {
                    setExamTimerConfig((prev) => {
                      const nextCustom = { ...prev.customSessionMinutes };
                      delete nextCustom[key];
                      return { ...prev, customSessionMinutes: nextCustom };
                    });
                  };
                  return (
                    <div
                      key={sess.id}
                      className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: sess.color || '#FF7A1F' }}
                          />
                          <span className="text-xs font-semibold truncate">{sess.name}</span>
                        </div>
                        <span className="text-[11px] font-mono-tabular text-[var(--accent)] font-semibold whitespace-nowrap">
                          {formatMinutesCompact(effectiveMin)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="number"
                            min={0}
                            max={23}
                            value={hours}
                            onChange={(e) => updateSessionHM(Number(e.target.value), minutes)}
                            className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                          />
                          <span className="text-[var(--text-tertiary)] shrink-0">h</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="number"
                            min={0}
                            max={59}
                            step={5}
                            value={minutes}
                            onChange={(e) => updateSessionHM(hours, Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono-tabular"
                          />
                          <span className="text-[var(--text-tertiary)] shrink-0">min</span>
                        </label>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-[var(--text-tertiary)]">
                        <span>{overrideMin ? 'Tempo próprio salvo' : 'Usando padrão geral'}</span>
                        {overrideMin && (
                          <button
                            type="button"
                            onClick={clearOverride}
                            className="text-[var(--accent)] hover:underline font-medium"
                          >
                            Usar padrão geral
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Cycle + Backup Policy */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div
            id="ciclo"
            className={`rounded-[20px] liquid-glass p-5 space-y-3 scroll-mt-24 ${sectionHighlightClass('ciclo')}`}
          >
            <h3 className="text-sm font-display font-semibold">Ciclo ENEM Ativo</h3>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Nome do ciclo</label>
              <input
                type="text"
                value={cycleName}
                onChange={(e) => setCycleName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">1º dia ENEM</label>
                <LiquidDatePicker
                  required
                  ariaLabel="Data do 1º dia ENEM"
                  value={enemDay1}
                  onChange={(iso) => setEnemDay1(iso)}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">2º dia ENEM</label>
                <LiquidDatePicker
                  required
                  ariaLabel="Data do 2º dia ENEM"
                  value={enemDay2}
                  onChange={(iso) => setEnemDay2(iso)}
                  className="w-full"
                />
              </div>
            </div>
          </div>

          <div className="rounded-[20px] liquid-glass p-5 space-y-3">
            <h3 className="text-sm font-display font-semibold">Política de Backup Preventivo</h3>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Pasta local dos backups</label>
              <input
                type="text"
                value={backupDir}
                onChange={(e) => setBackupDir(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Lembrete periódico (dias)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={backupFrequencyDays}
                  onChange={(e) => setBackupFrequencyDays(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Alerta após N alterações</label>
                <input
                  type="number"
                  min={5}
                  max={500}
                  value={backupVolumeThreshold}
                  onChange={(e) => setBackupVolumeThreshold(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm tabular-nums"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-6 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
          >
            Salvar alterações
          </button>
        </div>
      </form>

      {/* Direct Backup Import & Restore inside Settings */}
      <BackupRestoreSection
        glass
        title="Importar Arquivo de Backup (.enembackup)"
        subtitle="Adicione um arquivo de backup anterior aqui para visualizar a prévia dos dados e escolher entre mesclar ou substituir."
      />

      {/* Demo & Reset */}
      <div className="rounded-[20px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-display font-semibold">Base de Dados Local</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Popule dados de exemplo para testar gráficos ou comece seu planejamento do zero (cria backup prévio).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSeedDemo}
            className="px-4 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-1.5"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[var(--accent)]" /> Carregar dados demo
          </button>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-4 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/40 text-[var(--semantic-error)] text-xs font-semibold flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" /> Zerar sistema
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetAll}
                className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold"
              >
                Confirmar reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-2 rounded-full bg-[var(--surface-2)] text-xs"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Zona Crítica — Apagar Todos os Dados (Preservando Backups) */}
      <div
        id="zona-perigo"
        className={`rounded-[20px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4 border border-[var(--semantic-error)]/30 scroll-mt-24 ${sectionHighlightClass('zona-perigo')}`}
      >
        <div className="flex items-start gap-3 max-w-2xl">
          <div className="w-10 h-10 rounded-xl bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-display font-semibold text-[var(--semantic-error)]">
              Apagar todos os dados registrados (preservando backups)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Remove sessões de estudo, redações, simulados, provas ENEM, caderno de erros, tarefas, metas, eventos, Day Offs e anexos. Seu histórico e arquivos da aba <strong>Backup</strong> permanecem 100% intactos.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openWipeModal}
          className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" /> Apagar todos os dados
        </button>
      </div>

      {/* Mobile App (PWA) */}
      <div className="rounded-[20px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-display font-semibold">Aplicativo no Celular (PWA)</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Abra via QR Code no Android ou iPhone e adicione à tela inicial para usar em tela cheia como aplicativo.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('enemhub:open-pwa-modal'))}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
        >
          <Smartphone className="w-3.5 h-3.5" /> Conectar e instalar no celular
        </button>
      </div>

      {/* Offline Windows (Zero Node.js) */}
      <OfflineWindowsCard pushToast={pushToast} />

      {/* Modal 2 Etapas — Confirmação APAGAR DADOS */}
      <SpringModal
        open={wipeModalOpen}
        onClose={() => {
          if (!wipingData) setWipeModalOpen(false);
        }}
        ariaLabel="Apagar todos os dados registrados"
        zIndexClass="z-[85]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-display font-bold">
                {wipeStep === 1 ? 'Etapa 1 de 2 — Confirmar limpeza total' : 'Etapa 2 de 2 — Digitação obrigatória'}
              </h3>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                Seus backups salvos anteriormente serão preservados
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => {
              if (!wipingData) setWipeModalOpen(false);
            }}
            className="p-1.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {wipeStep === 1 ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[var(--semantic-error)]/10 border border-[var(--semantic-error)]/30 p-3.5 text-xs space-y-1.5 text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--semantic-error)]">
                Esta ação apagará todos os registros atuais do sistema:
              </p>
              <p>• Sessões do timer, matérias personalizadas e livros</p>
              <p>• Redações, notas C1–C5, corretores e arquivos anexados</p>
              <p>• Simulados, provas anteriores, gabaritos e anulações</p>
              <p>• Agenda, Day Offs, metas, caderno de erros e biblioteca</p>
              <p className="pt-1 font-semibold text-[var(--semantic-success)]">
                ✓ O histórico e os arquivos da aba Backup NÃO serão apagados.
              </p>
            </div>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer select-none">
              <input
                type="checkbox"
                checked={wipeAck}
                onChange={(e) => setWipeAck(e.target.checked)}
                className="mt-0.5 accent-[var(--semantic-error)]"
              />
              <span>
                Entendi que todos os dados atuais serão apagados permanentemente e que meu histórico de backups será mantido intacto.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWipeModalOpen(false)}
                className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!wipeAck}
                onClick={() => setWipeStep(2)}
                className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold disabled:opacity-40"
              >
                Avançar para confirmação final
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Para concluir, digite exatamente{' '}
              <strong className="font-mono text-[var(--semantic-error)]">APAGAR DADOS</strong>{' '}
              no campo abaixo:
            </p>

            <input
              type="text"
              autoFocus
              placeholder="APAGAR DADOS"
              value={wipeConfirmText}
              onChange={(e) => setWipeConfirmText(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm font-mono uppercase tracking-wider"
            />

            <div className="flex justify-between items-center gap-2 pt-2">
              <TactileBackButton
                onClick={() => {
                  if (!wipingData) setWipeStep(1);
                }}
                label="Voltar"
                ariaLabel="Voltar para etapa anterior"
                variant="arrow"
                className={`px-3.5 py-2 text-xs border border-[var(--border-hairline)] ${wipingData ? 'opacity-50 pointer-events-none' : ''}`}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={wipingData}
                  onClick={() => setWipeModalOpen(false)}
                  className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={wipingData || wipeConfirmText.trim() !== 'APAGAR DADOS'}
                  onClick={handleWipeAllData}
                  className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold disabled:opacity-40"
                >
                  {wipingData ? 'Apagando...' : 'Confirmar exclusão total'}
                </button>
              </div>
            </div>
          </div>
        )}
      </SpringModal>
    </div>
  );
}

function OfflineWindowsCard({
  pushToast,
}: {
  pushToast: (t: { message: string; tone?: 'success' | 'error' | 'info' | 'warning' }) => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const [backendEngine, setBackendEngine] = useState<'node' | 'local-browser'>('node');

  useEffect(() => {
    getBackendEngine().then(setBackendEngine).catch(() => {});
  }, []);

  return (
    <div className="rounded-[20px] liquid-glass p-5 flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <Laptop className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-display font-semibold">Rodar Offline no Windows (sem Node.js)</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {backendEngine === 'local-browser'
              ? 'Este aplicativo já está rodando 100% local no seu computador via iniciar.bat (sem Node.js).'
              : 'Baixe o pacote pronto (Nexo-Offline-Windows.zip), extraia em uma pasta e dê 2 cliques em iniciar.bat — sem precisar instalar Node.js.'}
          </p>
        </div>
      </div>

      {backendEngine === 'node' ? (
        <button
          type="button"
          disabled={downloading}
          onClick={async () => {
            setDownloading(true);
            try {
              await downloadOfflineWindowsBundle();
              pushToast({
                message: 'Pacote offline baixado! Extraia o ZIP e clique em iniciar.bat.',
                tone: 'success',
              });
            } catch (err) {
              pushToast({
                message: err instanceof Error ? err.message : 'Não foi possível baixar o pacote offline.',
                tone: 'error',
              });
            } finally {
              setDownloading(false);
            }
          }}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60 shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          {downloading ? 'Gerando pacote ZIP...' : 'Baixar para Windows (.zip)'}
        </button>
      ) : (
        <span className="px-3 py-1.5 rounded-full bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] text-xs font-semibold shrink-0">
          Modo Offline Ativo
        </span>
      )}
    </div>
  );
}

function formatSessionTimeBR(ts: number | null): string {
  if (!ts) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '—';
  }
}

async function resizeAvatarImageToDataUrl(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagem não suportado.'));
    el.src = dataUrl;
  });

  const targetSize = 256;
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  const minSide = Math.min(img.width, img.height);
  const sx = Math.max(0, (img.width - minSide) / 2);
  const sy = Math.max(0, (img.height - minSide) / 2);
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

  return canvas.toDataURL('image/jpeg', 0.86);
}

function AccountAndSessionsCard({ highlightClass }: { highlightClass: string }) {
  const { currentUser, clientIp, clientDevice, refreshAuth, refreshMeta, bumpData, logout, navigate, pushToast } =
    useAppStore();

  const [displayName, setDisplayName] = useState(currentUser?.display_name || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [avatarColor, setAvatarColor] = useState(currentUser?.avatar_color || AUTH_PROFILE_COLORS[0]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(currentUser?.avatar_url ?? null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [sessions, setSessions] = useState<AuthSessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  useEffect(() => {
    if (currentUser) {
      setDisplayName(currentUser.display_name || '');
      setBio(currentUser.bio || '');
      setAvatarColor(currentUser.avatar_color || AUTH_PROFILE_COLORS[0]);
      setAvatarUrl(currentUser.avatar_url ?? null);
    }
  }, [currentUser]);

  const handleSelectPhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({ message: 'Selecione um arquivo de imagem (PNG, JPG ou WebP).', tone: 'warning' });
      return;
    }
    setProcessingPhoto(true);
    try {
      const compressed = await resizeAvatarImageToDataUrl(file);
      setAvatarUrl(compressed);
      pushToast({
        message: 'Foto carregada! Clique em "Atualizar perfil" para salvar.',
        tone: 'info',
      });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Não foi possível processar esta imagem.',
        tone: 'error',
      });
    } finally {
      setProcessingPhoto(false);
    }
  };

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const res = await api.get<{ sessions: AuthSessionInfo[] }>('/auth/sessions');
      setSessions(res.sessions || []);
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, [currentUser?.id]);

  if (!currentUser) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      pushToast({ message: 'Informe um nome com pelo menos 2 caracteres.', tone: 'warning' });
      return;
    }
    setSavingProfile(true);
    try {
      await api.patch('/auth/me', {
        displayName: displayName.trim(),
        bio: bio.trim() || null,
        avatarColor,
        avatarUrl,
      });
      await refreshAuth();
      await refreshMeta();
      bumpData();
      pushToast({ message: 'Dados do seu perfil atualizados!', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao atualizar perfil.',
        tone: 'error',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 4) {
      pushToast({ message: 'A nova senha deve ter pelo menos 4 caracteres.', tone: 'warning' });
      return;
    }
    if (newPassword !== confirmPassword) {
      pushToast({ message: 'A confirmação de senha não coincide.', tone: 'warning' });
      return;
    }
    setSavingPassword(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast({ message: 'Senha alterada com sucesso.', tone: 'success' });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível alterar a senha.',
        tone: 'error',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRevokeSession = async (sessionId: number) => {
    try {
      const res = await api.del<{ ok: boolean; revokedCurrent?: boolean }>(`/auth/sessions/${sessionId}`);
      if (res.revokedCurrent) {
        await logout();
        return;
      }
      pushToast({ message: 'Sessão desconectada deste navegador/IP.', tone: 'info' });
      await loadSessions();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Erro ao encerrar sessão.',
        tone: 'error',
      });
    }
  };

  return (
    <div
      id="perfil-conta"
      className={`rounded-[22px] liquid-glass p-5 space-y-5 scroll-mt-24 ${highlightClass}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <UserAvatar
            displayName={currentUser.display_name}
            color={currentUser.avatar_color}
            avatarUrl={currentUser.avatar_url}
            size="lg"
            rounded="2xl"
            className="w-12 h-12 text-base"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-display font-semibold flex items-center gap-1.5">
                <UserCog className="w-4 h-4 text-[var(--accent)]" />
                <span>Perfil, Conta & Dispositivos</span>
              </h2>
              {currentUser.role === 'admin' && (
                <span className="text-[11px] font-semibold text-[var(--accent)] inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Administrador
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--text-secondary)] truncate">
              @{currentUser.username} · {clientDevice || 'Navegador'}
              {clientIp ? ` · IP ${clientIp}` : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-3.5 py-2 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Abrir Painel Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--semantic-error)]/40 text-[var(--semantic-error)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--semantic-error)]/10"
          >
            <LogOut className="w-3.5 h-3.5" /> Trocar perfil / Sair
          </button>
        </div>
      </div>

      {/* Edit Profile & Change Password */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-4 space-y-3"
        >
          <div className="text-xs font-semibold">Editar identidade do perfil</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nome de exibição</label>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Foco / descrição</label>
              <input
                type="text"
                maxLength={120}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Ex.: Medicina ENEM"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border-hairline)] p-3 space-y-2">
              <span className="block text-[11px] text-[var(--text-secondary)]">Foto do perfil</span>
              <div className="flex items-center gap-2.5">
                <UserAvatar
                  displayName={displayName || currentUser.display_name}
                  color={avatarColor}
                  avatarUrl={avatarUrl}
                  size="lg"
                  rounded="2xl"
                  className="w-12 h-12 text-base"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleSelectPhotoFile(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{processingPhoto ? 'Carregando...' : avatarUrl ? 'Trocar foto' : 'Escolher foto'}</span>
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl(null)}
                      className="px-2 py-1.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--semantic-error)] text-[11px] font-medium text-[var(--semantic-error)] transition-colors"
                    >
                      Remover
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-[var(--surface-1)]/80 border border-[var(--border-hairline)] p-3 space-y-2">
              <span className="block text-[11px] text-[var(--text-secondary)]">Cor do avatar</span>
              <div className="flex flex-wrap gap-1.5">
                {AUTH_PROFILE_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Selecionar cor ${hex}`}
                    onClick={() => setAvatarColor(hex)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                      avatarColor === hex
                        ? 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-1)]'
                        : ''
                    }`}
                    style={{ backgroundColor: hex }}
                  >
                    {avatarColor === hex && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile || processingPhoto}
              className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {savingProfile ? 'Salvando...' : 'Atualizar perfil'}
            </button>
          </div>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] p-4 space-y-3"
        >
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" /> Alterar senha
          </div>
          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Senha atual</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nova senha</label>
                <input
                  type="password"
                  required
                  minLength={4}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Confirmar nova senha</label>
                <input
                  type="password"
                  required
                  minLength={4}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPassword}
              className="px-4 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold disabled:opacity-50"
            >
              {savingPassword ? 'Alterando...' : 'Alterar senha'}
            </button>
          </div>
        </form>
      </div>

      {/* Connected devices & IPs */}
      <div className="pt-2 border-t border-[var(--border-hairline)]/60 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
            <Laptop className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Navegadores e IPs conectados neste perfil ({sessions.length})</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSessions()}
            disabled={loadingSessions}
            className="text-[11px] font-medium text-[var(--accent)] hover:underline"
          >
            {loadingSessions ? 'Atualizando...' : 'Atualizar'}
          </button>
        </div>

        {sessions.length === 0 ? (
          <div className="text-xs text-[var(--text-tertiary)]">Nenhuma outra sessão ativa registrada.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold truncate flex items-center gap-1.5">
                    <span>{s.device_label}</span>
                    {s.is_current && (
                      <span className="text-[10px] font-semibold text-[var(--semantic-success)]">· Este dispositivo</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                    IP <span className="font-mono text-[var(--text-secondary)]">{s.ip_address}</span> ·{' '}
                    {s.remember_device ? 'Conectado continuamente' : 'Sessão temporária'} · Visto em{' '}
                    {formatSessionTimeBR(s.last_seen_at)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeSession(s.id)}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] hover:border-[var(--semantic-error)] text-[11px] font-medium text-[var(--semantic-error)] inline-flex items-center gap-1 shrink-0"
                >
                  <LogOut className="w-3 h-3" /> Desconectar
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

