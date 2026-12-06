import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  Check,
  Clock,
  Timer as TimerIcon,
  Repeat,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Edit3,
  ArrowRight,
  CalendarClock,
  X,
  Flag,
  Play,
  BookOpen,
} from 'lucide-react';
import { api } from '../lib/api';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { LiquidTimePicker } from '../components/LiquidTimePicker';
import { TopicSelector, findSyllabusTopic } from '../components/TopicSelector';
import { IOS_ICON_SPRING, IOS_ROUTE_EASE } from '../components/motionConfig';
import { useAppStore } from '../stores/useAppStore';
import {
  addDaysISO,
  computeStudyDay,
  formatDateBR,
  formatLongDayTitle,
  formatShortDayTitle,
  getWeekBounds,
  parseDateISO,
} from '../shared/rules';
import type { Book, RepeatRule, RepeatType, Subject, Task } from '../shared/types';

const WD_LABELS = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];

export function TodoPage() {
  const { route, navigate, startTimer, dataVersion, bumpData, pushToast, playSound } = useAppStore();
  const isDiaView = new URLSearchParams(route.split('?')[1] || '').get('view') === 'dia';

  const [selectedDate, setSelectedDate] = useState(() => computeStudyDay(Date.now(), 5));
  const [weekFrom, setWeekFrom] = useState(() => getWeekBounds(computeStudyDay(Date.now(), 5)).from);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [weekSummary, setWeekSummary] = useState<Array<{ date: string; total: number; done: number }>>([]);
  const [overdue, setOverdue] = useState<Task[]>([]);
  const [dayGrid, setDayGrid] = useState<Array<{
    hour: number;
    label: string;
    slots: Array<{ slotIndex: number; timeRange: string; subjectName: string | null; color: string | null }>;
  }>>([]);
  const [diaEditMode, setDiaEditMode] = useState(false);

  // Inline creation state (YPT print 7)
  const [addingSubjectId, setAddingSubjectId] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newStartTime, setNewStartTime] = useState('');
  const [newDurationMin, setNewDurationMin] = useState<number | ''>('');
  const [newPriority, setNewPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [newBookId, setNewBookId] = useState<number | ''>('');
  const [newRepeatType, setNewRepeatType] = useState<RepeatType>('none');
  const [newWeekdays, setNewWeekdays] = useState<number[]>([]);
  const [newRepeatEnd, setNewRepeatEnd] = useState('');
  const [newTopicKey, setNewTopicKey] = useState<string | null>(null);
  const [showRepeatPanel, setShowRepeatPanel] = useState(false);

  // Edit task modal state
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubjectId, setEditSubjectId] = useState<number>(0);
  const [editDate, setEditDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editDurationMin, setEditDurationMin] = useState<number | ''>('');
  const [editPriority, setEditPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [editBookId, setEditBookId] = useState<number | ''>('');
  const [editTopicKey, setEditTopicKey] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState('');

  const loadTasks = () => {
    Promise.all([
      api.get<Subject[]>('/subjects'),
      api.get<{ tasks: Task[]; weekSummary: Array<{ date: string; total: number; done: number }>; overdue: Task[] }>(
        `/tasks?date=${selectedDate}&weekFrom=${weekFrom}`
      ),
      api.get<{ grid: typeof dayGrid }>(`/stats/day/${selectedDate}`),
      api.get<Book[]>('/books'),
    ])
      .then(([subs, tData, dStats, bList]) => {
        setSubjects(subs);
        setTasks(tData.tasks);
        setWeekSummary(tData.weekSummary);
        setOverdue(tData.overdue);
        setDayGrid(dStats.grid);
        setBooks(Array.isArray(bList) ? bList : []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadTasks();
  }, [selectedDate, weekFrom, dataVersion]);

  useEffect(() => {
    const onNewTask = (ev: Event) => {
      const prefill = (
        ev as CustomEvent<{
          prefill?: {
            title?: string;
            date?: string;
            time?: string;
            duration?: number;
            subject?: { id?: number | null; name?: string };
          };
        }>
      ).detail?.prefill;
      if (prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date)) {
        setSelectedDate(prefill.date);
        setWeekFrom(getWeekBounds(prefill.date).from);
      }
      let targetSubjectId = subjects[0]?.id ?? null;
      if (prefill?.subject?.id && subjects.some((s) => s.id === prefill.subject?.id)) {
        targetSubjectId = prefill.subject.id;
      } else if (prefill?.subject?.name) {
        const needle = prefill.subject.name.toLowerCase();
        const found = subjects.find((s) => s.name.toLowerCase().includes(needle));
        if (found) targetSubjectId = found.id;
      }
      if (targetSubjectId !== null) {
        setAddingSubjectId(targetSubjectId);
      }
      setNewTitle(prefill?.title || '');
      setNewStartTime(prefill?.time || '');
      setNewDurationMin(typeof prefill?.duration === 'number' ? prefill.duration : '');
    };
    window.addEventListener('enemhub:new-task', onNewTask);
    return () => window.removeEventListener('enemhub:new-task', onNewTask);
  }, [subjects]);

  const shiftWeek = (deltaWeeks: number) => {
    const nextFrom = addDaysISO(weekFrom, deltaWeeks * 7);
    setWeekFrom(nextFrom);
    setSelectedDate(nextFrom);
  };

  const handleToggle = async (t: Task) => {
    const becomingDone = !t.done;
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, done: becomingDone ? 1 : 0 } : x)));
    await api.post(`/tasks/${t.id}/toggle`, { date: selectedDate });
    if (becomingDone) {
      playSound('task_done');
    }
    bumpData();
  };

  const handleCreateTask = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!addingSubjectId || !newTitle.trim()) return;
    const repeatRule: RepeatRule | null =
      newRepeatType === 'none'
        ? null
        : {
            type: newRepeatType,
            weekdays: newRepeatType === 'weekdays' ? newWeekdays : undefined,
            endDate: newRepeatEnd || null,
          };

    await api.post('/tasks', {
      subject_id: addingSubjectId,
      title: newTitle.trim(),
      date: selectedDate,
      start_time: newStartTime || null,
      duration_min: newDurationMin ? Number(newDurationMin) : null,
      priority: newPriority,
      repeat_rule: repeatRule,
      linked_type: newBookId ? 'book' : null,
      linked_id: newBookId ? Number(newBookId) : null,
      syllabus_key: newTopicKey || null,
    });
    setNewTitle('');
    setNewStartTime('');
    setNewDurationMin('');
    setNewPriority('medium');
    setNewBookId('');
    setNewTopicKey(null);
    setNewRepeatType('none');
    setShowRepeatPanel(false);
    bumpData();
    playSound('save_item');
    pushToast({ message: 'Tarefa adicionada!', tone: 'success' });
  };

  const openEditTask = (t: Task) => {
    setEditingTask(t);
    setEditTitle(t.title);
    setEditSubjectId(t.subject_id);
    setEditDate(t.date);
    setEditStartTime(t.start_time || '');
    setEditDurationMin(t.duration_min || '');
    setEditPriority(t.priority || 'medium');
    setEditBookId(t.linked_type === 'book' && t.linked_id ? t.linked_id : '');
    setEditTopicKey(t.syllabus_key ?? null);
    setEditNotes(t.notes || '');
  };

  const handleSaveEditTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;
    await api.patch(`/tasks/${editingTask.id}`, {
      subject_id: editSubjectId,
      title: editTitle.trim(),
      date: editDate,
      start_time: editStartTime || null,
      duration_min: editDurationMin ? Number(editDurationMin) : null,
      priority: editPriority,
      notes: editNotes.trim() || null,
      linked_type: editBookId ? 'book' : editingTask.linked_type === 'book' ? null : editingTask.linked_type,
      linked_id: editBookId ? Number(editBookId) : editingTask.linked_type === 'book' ? null : editingTask.linked_id,
      syllabus_key: editTopicKey || null,
    });
    setEditingTask(null);
    bumpData();
    playSound('save_item');
    pushToast({ message: 'Tarefa atualizada!', tone: 'success' });
  };

  const handleDeleteTask = async (t: Task) => {
    await api.del(`/tasks/${t.id}`);
    pushToast({
      message: `Tarefa "${t.title}" movida para a lixeira.`,
      undoAction: async () => {
        await api.post(`/trash/tasks/${t.id}/restore`);
        bumpData();
      },
    });
    bumpData();
  };

  const handleRescheduleOverdue = async () => {
    await api.post('/tasks/reschedule-overdue', { today: selectedDate });
    pushToast({ message: 'Tarefas atrasadas reagendadas para hoje!', tone: 'success' });
    bumpData();
  };

  const activeSubject = subjects.find((s) => s.id === addingSubjectId);

  // Map planned tasks onto 24x6 hour grid for Visão Dia comparison
  const plannedSlotMap = new Set<string>();
  for (const t of tasks) {
    if (t.start_time) {
      const [hh, mm] = t.start_time.split(':').map(Number);
      const dur = t.duration_min ?? 30;
      const startTotalMin = hh * 60 + mm;
      const slotsCount = Math.max(1, Math.ceil(dur / 10));
      for (let i = 0; i < slotsCount; i++) {
        const mTotal = (startTotalMin + i * 10) % (24 * 60);
        const h = Math.floor(mTotal / 60);
        const sIdx = Math.floor((mTotal % 60) / 10);
        plannedSlotMap.add(`${h}-${sIdx}`);
      }
    }
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Header: Date + View Toggle (To-Do / Dia) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold lowercase">{formatShortDayTitle(selectedDate)}</h2>
          <p className="text-xs text-[var(--text-secondary)]">Organize tarefas por matéria com horários e repetições</p>
        </div>

        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)]">
          <SegmentedPills
            groupId="todo-view-mode"
            value={isDiaView ? 'dia' : 'todo'}
            onChange={(v) => navigate(v === 'dia' ? '/todo?view=dia' : '/todo')}
            buttonClassName="px-4 py-1.5"
            options={[
              { value: 'todo', label: 'To-Do' },
              { value: 'dia', label: 'Visão Dia' },
            ]}
          />
        </div>
      </div>

      {/* YPT Week Strip (7 columns: 2.seg. 3.ter. ... + summary badge) */}
      <div className="rounded-[20px] liquid-glass p-3 flex items-center gap-2">
        <motion.button
          type="button"
          whileHover={{ x: -2, scale: 1.05 }}
          whileTap={{ scale: 0.88, x: -4 }}
          transition={IOS_ICON_SPRING}
          aria-label="Semana anterior"
          onClick={() => shiftWeek(-1)}
          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </motion.button>

        <div className="grid grid-cols-7 gap-1.5 flex-1">
          {weekSummary.map((ws) => {
            const dt = parseDateISO(ws.date);
            const wd = WD_LABELS[dt.getDay()];
            const selected = ws.date === selectedDate;
            const allDone = ws.total > 0 && ws.done === ws.total;
            return (
              <button
                key={ws.date}
                type="button"
                onClick={() => setSelectedDate(ws.date)}
                className={`py-2 px-1 rounded-2xl flex flex-col items-center gap-1.5 transition-colors ${
                  selected ? 'bg-[var(--surface-2)]' : 'hover:bg-[var(--surface-2)]/50'
                }`}
              >
                <span
                  className={`text-xs pb-0.5 border-b-2 ${
                    selected ? 'border-[var(--text-primary)] font-bold text-[var(--text-primary)]' : 'border-transparent text-[var(--text-secondary)]'
                  }`}
                >
                  {dt.getDate()}.{wd}
                </span>
                <span className="min-w-[28px] h-6 px-1.5 rounded-lg bg-[var(--surface-3)] text-[11px] font-mono-tabular flex items-center justify-center">
                  {ws.total === 0 ? '–' : allDone ? <Check className="w-3.5 h-3.5 text-[var(--accent)]" /> : `${ws.done}/${ws.total}`}
                </span>
              </button>
            );
          })}
        </div>

        <button type="button" aria-label="Próxima semana" onClick={() => shiftWeek(1)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Overdue section */}
      {overdue.length > 0 && !isDiaView && (
        <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--semantic-warning)]/40 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--semantic-warning)] flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4" /> Tarefas atrasadas ({overdue.length})
            </span>
            <button
              type="button"
              onClick={handleRescheduleOverdue}
              className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
            >
              Reagendar tudo para hoje
            </button>
          </div>
          <div className="space-y-1">
            {overdue.slice(0, 4).map((o) => (
              <div key={o.id} className="text-xs text-[var(--text-secondary)] flex items-center justify-between">
                <span className="truncate">{o.title} ({o.subject_name})</span>
                <span className="font-mono-tabular">{formatDateBR(o.date)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Content: Either To-Do by Subject or Visão Dia (Split) */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={isDiaView ? 'todo-dia' : 'todo-lista'}
          initial={{ opacity: 0, x: isDiaView ? 14 : -14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: isDiaView ? -12 : 12 }}
          transition={{ duration: 0.16, ease: IOS_ROUTE_EASE }}
          className={`grid grid-cols-1 ${isDiaView ? 'lg:grid-cols-12' : ''} gap-5`}
        >
        {/* Tasks list */}
        <div className={`${isDiaView ? 'lg:col-span-6' : ''} space-y-3`}>
          {isDiaView && (
            <div className="flex items-center justify-between px-1">
              <span className="text-sm font-semibold capitalize">{formatLongDayTitle(selectedDate)}</span>
              <button
                type="button"
                onClick={() => setAddingSubjectId(subjects[0]?.id ?? null)}
                className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> + To-do
              </button>
            </div>
          )}

          <div className="rounded-[20px] liquid-glass divide-y divide-[var(--border-hairline)]">
            {subjects.map((s) => {
              const subTasks = tasks.filter((t) => t.subject_id === s.id);
              const isAddingHere = addingSubjectId === s.id;

              return (
                <div key={s.id} className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="w-1 h-5 rounded-full" style={{ backgroundColor: s.color }} />
                      <span className="text-sm font-bold">{s.name}</span>
                      {subTasks.length > 0 && (
                        <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular">
                          {subTasks.filter((t) => t.done).length}/{subTasks.length}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Adicionar tarefa em ${s.name}`}
                      onClick={() => {
                        setAddingSubjectId(isAddingHere ? null : s.id);
                        setNewTitle('');
                      }}
                      className="w-7 h-7 rounded-lg border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Existing tasks */}
                  {subTasks.map((t) => {
                    const linkedBook = t.linked_type === 'book' && t.linked_id ? books.find((b) => b.id === t.linked_id) : undefined;
                    const linkedTopic = findSyllabusTopic(t.syllabus_key);
                    return (
                    <div key={t.id} className="flex items-center justify-between gap-3 pl-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.1 }}
                          whileTap={{ scale: 0.82 }}
                          transition={IOS_ICON_SPRING}
                          aria-label={`Concluir ${t.title}`}
                          onClick={() => handleToggle(t)}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            t.done ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]' : 'border-[var(--border-hairline)]'
                          }`}
                        >
                          <AnimatePresence initial={false}>
                            {t.done === 1 && (
                              <motion.span
                                key="check"
                                initial={{ scale: 0.2, opacity: 0, rotate: -20 }}
                                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                                exit={{ scale: 0.2, opacity: 0 }}
                                transition={IOS_ICON_SPRING}
                                className="inline-flex"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </motion.button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`text-sm truncate ${t.done ? 'line-through text-[var(--text-tertiary)]' : ''}`}>{t.title}</span>
                            {t.priority === 'high' && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] text-[10px] font-semibold shrink-0">
                                Alta
                              </span>
                            )}
                            {t.priority === 'low' && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--text-tertiary)] text-[10px] shrink-0">
                                Baixa
                              </span>
                            )}
                          </div>
                          {(t.start_time || t.duration_min || t.repeat_rule || t.notes || linkedBook || linkedTopic) && (
                            <div className="text-[11px] text-[var(--text-tertiary)] flex flex-wrap items-center gap-2 font-mono-tabular">
                              {t.start_time && <span>{t.start_time}</span>}
                              {t.duration_min && <span>{t.duration_min} min</span>}
                              {t.repeat_rule && t.repeat_rule.type !== 'none' && <span>Repete</span>}
                              {linkedTopic && (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    navigate(`/conteudos/${encodeURIComponent(linkedTopic.key)}`);
                                  }}
                                  className="font-sans text-[var(--accent)] hover:underline truncate max-w-[220px]"
                                >
                                  {linkedTopic.title}
                                </button>
                              )}
                              {linkedBook && (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    navigate('/leituras');
                                  }}
                                  className="font-sans inline-flex items-center gap-1 text-[var(--accent)] hover:underline truncate max-w-[200px]"
                                >
                                  <BookOpen className="w-3 h-3 shrink-0" />
                                  {linkedBook.title}
                                </button>
                              )}
                              {t.notes && <span className="font-sans truncate max-w-[200px]">· {t.notes}</span>}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Editar ${t.title}`}
                          onClick={() => openEditTask(t)}
                          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <motion.button
                          type="button"
                          whileHover={{ scale: 1.12 }}
                          whileTap={{ scale: 0.86 }}
                          transition={IOS_ICON_SPRING}
                          aria-label={`Iniciar timer para ${t.title}`}
                          onClick={() => startTimer(s.id, null, t.id, 'stopwatch', t.syllabus_key ?? null)}
                          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--accent)]"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </motion.button>
                        <button
                          type="button"
                          aria-label={`Excluir ${t.title}`}
                          onClick={() => handleDeleteTask(t)}
                          className="p-1.5 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    );
                  })}

                  {/* Inline YPT task creator + floating pill toolbar (Print 7) */}
                  {isAddingHere && (
                    <form onSubmit={handleCreateTask} className="pl-3 space-y-2.5 pt-1">
                      <div className="flex items-center gap-2.5">
                        <div className="w-5 h-5 rounded-md border border-[var(--border-hairline)] shrink-0" />
                        <input
                          autoFocus
                          type="text"
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          placeholder="Inserir To-Do"
                          className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-tertiary)] border-b border-[var(--border-hairline)] pb-1 focus:border-[var(--accent)]"
                        />
                        <button type="submit" className="px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
                          Salvar
                        </button>
                      </div>

                      {/* Floating Pill Toolbar (Matéria, Hora de início, Duração, Repetir) */}
                      <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: activeSubject?.color || s.color }} />
                          <LiquidSelect
                            compact
                            ariaLabel="Matéria da tarefa"
                            value={addingSubjectId}
                            onChange={(v) => setAddingSubjectId(Number(v))}
                            options={subjects.map((sub) => ({ value: sub.id, label: sub.name, dotColor: sub.color }))}
                            className="text-xs"
                          />
                        </div>

                        <span className="text-[var(--border-hairline)]">|</span>

                        <LiquidTimePicker
                          bare
                          compact
                          ariaLabel="Hora de início"
                          placeholder="Horário"
                          value={newStartTime}
                          onChange={setNewStartTime}
                        />

                        <span className="text-[var(--border-hairline)]">|</span>

                        <label className="flex items-center gap-1 text-[var(--text-secondary)]">
                          <TimerIcon className="w-3.5 h-3.5" />
                          <input
                            type="number"
                            min={5}
                            max={600}
                            placeholder="min"
                            aria-label="Duração em minutos"
                            value={newDurationMin}
                            onChange={(e) => setNewDurationMin(e.target.value ? Number(e.target.value) : '')}
                            className="w-14 bg-transparent outline-none tabular-nums"
                          />
                        </label>

                        <span className="text-[var(--border-hairline)]">|</span>

                        <div className="flex items-center gap-1 text-[var(--text-secondary)]">
                          <Flag className="w-3.5 h-3.5" />
                          <LiquidSelect
                            compact
                            ariaLabel="Prioridade da tarefa"
                            value={newPriority}
                            onChange={(v) => setNewPriority(v as 'low' | 'medium' | 'high')}
                            options={[
                              { value: 'low', label: 'Baixa' },
                              { value: 'medium', label: 'Média' },
                              { value: 'high', label: 'Alta' },
                            ]}
                            className="text-xs text-[var(--text-primary)]"
                          />
                        </div>

                        <span className="text-[var(--border-hairline)]">|</span>

                        <TopicSelector
                          compact
                          value={newTopicKey}
                          onChange={(k) => setNewTopicKey(k)}
                          preferredArea={activeSubject?.area}
                          placeholder="Tópico do edital (opc.)"
                          className="min-w-[190px] max-w-[280px]"
                        />

                        {books.length > 0 && (
                          <>
                            <div className="flex items-center gap-1 text-[var(--text-secondary)]">
                              <BookOpen className="w-3.5 h-3.5" />
                              <LiquidSelect
                                compact
                                ariaLabel="Vincular livro à tarefa"
                                value={newBookId}
                                onChange={(v) => setNewBookId(v ? Number(v) : '')}
                                options={[
                                  { value: '', label: 'Sem livro' },
                                  ...books.map((b) => ({ value: b.id, label: b.title })),
                                ]}
                                className="text-xs text-[var(--text-primary)]"
                              />
                            </div>
                            <span className="text-[var(--border-hairline)]">|</span>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setShowRepeatPanel((v) => !v)}
                          className={`flex items-center gap-1 ${newRepeatType !== 'none' ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'}`}
                        >
                          <Repeat className="w-3.5 h-3.5" />
                          <span>Repetir</span>
                        </button>
                      </div>

                      {showRepeatPanel && (
                        <div className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-2 text-xs">
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                ['none', 'Nunca'],
                                ['daily', 'Todos os dias'],
                                ['weekdays', 'Dias da semana'],
                                ['weekly', 'Semanal'],
                                ['monthly', 'Mensal'],
                              ] as const
                            ).map(([val, lbl]) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => setNewRepeatType(val)}
                                className={`px-2.5 py-1 rounded-full border ${
                                  newRepeatType === val ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent' : 'border-[var(--border-hairline)]'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                          {newRepeatType === 'weekdays' && (
                            <div className="flex gap-1.5">
                              {WD_LABELS.map((lbl, idx) => (
                                <button
                                  key={lbl}
                                  type="button"
                                  onClick={() =>
                                    setNewWeekdays((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]))
                                  }
                                  className={`px-2 py-1 rounded-lg border ${
                                    newWeekdays.includes(idx) ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-hairline)]'
                                  }`}
                                >
                                  {lbl}
                                </button>
                              ))}
                            </div>
                          )}
                          {newRepeatType !== 'none' && (
                            <div className="flex items-center gap-2">
                              <span>Até:</span>
                              <LiquidDatePicker
                                compact
                                ariaLabel="Repetir até"
                                value={newRepeatEnd}
                                onChange={(iso) => setNewRepeatEnd(iso)}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Visão Dia (Print 5): 24x6 Tempo de estudo grid comparing Planejado vs Realizado */}
        {isDiaView && (
          <div className="lg:col-span-6 rounded-[20px] liquid-glass p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Tempo de estudo</h3>
                <p className="text-xs text-[var(--text-secondary)]">Preenchido = realizado · Tracejado = planejado com horário</p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Modo visualização"
                  onClick={() => setDiaEditMode(false)}
                  className={`p-2 rounded-full ${!diaEditMode ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-tertiary)]'}`}
                >
                  <Eye className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Modo edição"
                  onClick={() => setDiaEditMode(true)}
                  className={`p-2 rounded-full ${diaEditMode ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-tertiary)]'}`}
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Voltar ao To-Do"
                  onClick={() => navigate('/todo')}
                  className="p-2 rounded-full bg-[var(--surface-2)]"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1 rounded-2xl bg-[var(--surface-2)] p-3">
              {dayGrid.map((row) => (
                <div key={row.hour} className="flex items-center gap-2">
                  <span className="w-4 text-right text-[10px] font-mono-tabular text-[var(--text-tertiary)]">{row.label}</span>
                  <div className="grid grid-cols-6 gap-1 flex-1">
                    {row.slots.map((sl) => {
                      const isPlanned = plannedSlotMap.has(`${row.hour}-${sl.slotIndex}`);
                      return (
                        <div
                          key={sl.slotIndex}
                          title={sl.subjectName ? `${sl.timeRange} · ${sl.subjectName}` : isPlanned ? `${sl.timeRange} · Planejado` : sl.timeRange}
                          className={`h-3 rounded-[3px] ${isPlanned && !sl.color ? 'border border-dashed border-[var(--accent)]' : ''}`}
                          style={{
                            backgroundColor: sl.color ?? 'var(--surface-3)',
                            opacity: sl.color ? 1 : 0.4,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        </motion.div>
      </AnimatePresence>

      {/* Edit Task Modal */}
      <SpringModal
        open={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        ariaLabel="Editar tarefa"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveEditTask} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Editar tarefa</h3>
            <button type="button" aria-label="Fechar edição de tarefa" onClick={() => setEditingTask(null)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Título</label>
            <input type="text" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria</label>
              <LiquidSelect
                ariaLabel="Matéria da tarefa em edição"
                value={editSubjectId}
                onChange={(v) => setEditSubjectId(Number(v))}
                options={subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color }))}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Prioridade</label>
              <LiquidSelect
                ariaLabel="Prioridade da tarefa em edição"
                value={editPriority}
                onChange={(v) => setEditPriority(v as 'low' | 'medium' | 'high')}
                options={[
                  { value: 'low', label: 'Baixa' },
                  { value: 'medium', label: 'Média' },
                  { value: 'high', label: 'Alta' },
                ]}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Data</label>
              <LiquidDatePicker
                compact
                required
                ariaLabel="Data da tarefa"
                value={editDate}
                onChange={(iso) => setEditDate(iso)}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Início</label>
              <LiquidTimePicker
                compact
                ariaLabel="Hora de início da tarefa"
                value={editStartTime}
                onChange={setEditStartTime}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Duração (min)</label>
              <input type="number" min={1} max={720} value={editDurationMin} onChange={(e) => setEditDurationMin(e.target.value ? Number(e.target.value) : '')} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-2.5 py-2 text-xs font-mono-tabular" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Livro vinculado (opcional)</label>
            <LiquidSelect
              ariaLabel="Livro vinculado na tarefa"
              value={editBookId}
              onChange={(v) => setEditBookId(v ? Number(v) : '')}
              options={[
                { value: '', label: 'Nenhum livro vinculado' },
                ...books.map((b) => ({ value: b.id, label: b.title })),
              ]}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Conteúdo do edital (opcional)</label>
            <TopicSelector
              compact
              value={editTopicKey}
              onChange={(k) => setEditTopicKey(k)}
              preferredArea={subjects.find((sub) => sub.id === editSubjectId)?.area}
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Observações (opcional)</label>
            <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditingTask(null)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Salvar</button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
