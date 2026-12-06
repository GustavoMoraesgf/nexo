import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Filter,
  History,
  X,
  Trash2,
  Calendar as CalendarIcon,
  Coffee,
} from 'lucide-react';
import { api } from '../lib/api';
import { ColorPicker } from '../components/ColorPicker';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { LiquidTimePicker } from '../components/LiquidTimePicker';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { IOS_ICON_SPRING } from '../components/motionConfig';
import { useAppStore } from '../stores/useAppStore';
import {
  SUBJECT_COLOR_PALETTE,
  computeStudyDay,
  formatDateBR,
  formatHM,
  formatMonthFull,
  getHeatmapLevel,
} from '../shared/rules';
import type { CalendarEvent, DayOff } from '../shared/types';

const HEAT_VARS = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)', 'var(--heat-5)'];

const CATEGORIES = [
  ['feriados', 'Feriados'],
  ['enem', 'ENEM e vestibulares'],
  ['simulados', 'Simulados'],
  ['redacoes', 'Redações'],
  ['leituras', 'Leituras'],
  ['tarefas', 'Tarefas'],
  ['pessoal', 'Pessoal'],
] as const;

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(CATEGORIES);

type SourceFilter = 'all' | 'system' | 'dayoff';

export function CalendarPage() {
  const { setDayDrawerDate, dataVersion, bumpData, pushToast, playSound } = useAppStore();
  const todayIso = computeStudyDay(Date.now(), 5);
  const todayYear = Number(todayIso.slice(0, 4));
  const todayMonth0 = Number(todayIso.slice(5, 7)) - 1;

  const [year, setYear] = useState(() => todayYear);
  const [month0, setMonth0] = useState(() => todayMonth0);
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [historyMode, setHistoryMode] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedCats, setSelectedCats] = useState<string[]>([]);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');

  const [calData, setCalData] = useState<{
    events: CalendarEvent[];
    upcomingEvents: CalendarEvent[];
    dayOffs: DayOff[];
    history: {
      studyDays: Array<{ study_day: string; total_sec: number }>;
      essayDays: Array<{ done_date: string; count: number }>;
      examDoneDays: Array<{ date: string; count: number }>;
    };
  }>({
    events: [],
    upcomingEvents: [],
    dayOffs: [],
    history: { studyDays: [], essayDays: [], examDoneDays: [] },
  });

  // Event creation modal state
  const [eventModal, setEventModal] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evStart, setEvStart] = useState(todayIso);
  const [evEnd, setEvEnd] = useState(todayIso);
  const [evAllDay, setEvAllDay] = useState(true);
  const [evStartTime, setEvStartTime] = useState('09:00');
  const [evEndTime, setEvEndTime] = useState('10:00');
  const [evCategory, setEvCategory] = useState<CalendarEvent['category']>('pessoal');
  const [evColor, setEvColor] = useState('#FF7A1F');
  const [evNotes, setEvNotes] = useState('');

  useEffect(() => {
    const onFilterToggle = () => setShowFilters((v) => !v);
    const onNewEvent = (ev: Event) => {
      const prefill = (
        ev as CustomEvent<{ prefill?: { title?: string; date?: string; time?: string; endTime?: string } }>
      ).detail?.prefill;
      const targetDate = prefill?.date && /^\d{4}-\d{2}-\d{2}$/.test(prefill.date) ? prefill.date : todayIso;
      setEvTitle(prefill?.title || '');
      setEvStart(targetDate);
      setEvEnd(targetDate);
      setEvAllDay(!prefill?.time);
      setEvStartTime(prefill?.time || '09:00');
      setEvEndTime(prefill?.endTime || '10:00');
      setEvNotes('');
      setEventModal(true);
    };
    window.addEventListener('enemhub:toggle-cal-filter', onFilterToggle);
    window.addEventListener('enemhub:new-event', onNewEvent);
    return () => {
      window.removeEventListener('enemhub:toggle-cal-filter', onFilterToggle);
      window.removeEventListener('enemhub:new-event', onNewEvent);
    };
  }, [todayIso]);

  const monthCells = useMemo(() => {
    const first = new Date(year, month0, 1, 12);
    const startOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startOffset);

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({ iso, dayNum: d.getDate(), inMonth: d.getMonth() === month0 });
    }
    return cells;
  }, [year, month0]);

  useEffect(() => {
    if (monthCells.length === 0) return;
    const from = monthCells[0].iso;
    const to = monthCells[monthCells.length - 1].iso;
    const catQs = selectedCats.length > 0 ? `&categories=${selectedCats.join(',')}` : '';
    api
      .get<typeof calData>(`/calendar?from=${from}&to=${to}${catQs}`)
      .then((res) =>
        setCalData({
          events: res.events ?? [],
          upcomingEvents: res.upcomingEvents ?? [],
          dayOffs: res.dayOffs ?? [],
          history: res.history ?? { studyDays: [], essayDays: [], examDoneDays: [] },
        })
      )
      .catch(() => {});
  }, [year, month0, selectedCats, dataVersion, monthCells]);

  const studyMap = useMemo(() => new Map(calData.history.studyDays.map((x) => [x.study_day, x.total_sec])), [calData]);
  const essayMap = useMemo(() => new Map(calData.history.essayDays.map((x) => [x.done_date, x.count])), [calData]);
  const examMap = useMemo(() => new Map(calData.history.examDoneDays.map((x) => [x.date, x.count])), [calData]);
  const dayOffMap = useMemo(() => new Map((calData.dayOffs ?? []).map((x) => [x.date, x])), [calData.dayOffs]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(year, month0 + delta, 1, 12);
    setYear(dt.getFullYear());
    setMonth0(dt.getMonth());
  };

  const jumpToToday = () => {
    setYear(todayYear);
    setMonth0(todayMonth0);
  };

  const filteredEvents = useMemo(() => {
    if (sourceFilter === 'dayoff') return [];
    return calData.events;
  }, [calData.events, sourceFilter]);

  const monthPrefix = `${year}-${String(month0 + 1).padStart(2, '0')}`;
  const monthStats = useMemo(() => {
    let studySec = 0;
    for (const [day, sec] of studyMap.entries()) {
      if (day.startsWith(monthPrefix)) studySec += sec;
    }
    const systemCount = calData.events.length;
    const dayOffCount = (calData.dayOffs ?? []).filter((d) => d.date.startsWith(monthPrefix)).length;
    return { studySec, systemCount, dayOffCount };
  }, [studyMap, monthPrefix, calData.events, calData.dayOffs]);

  const resetEventForm = () => {
    setEvTitle('');
    setEvStart(todayIso);
    setEvEnd(todayIso);
    setEvAllDay(true);
    setEvStartTime('09:00');
    setEvEndTime('10:00');
    setEvNotes('');
  };

  const handleCreateEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;

    const payload = {
      title: evTitle.trim(),
      start_date: evStart,
      end_date: evEnd || evStart,
      all_day: evAllDay,
      start_time: evAllDay ? null : evStartTime,
      end_time: evAllDay ? null : evEndTime,
      category: evCategory,
      color: evColor,
      notes: evNotes.trim() || null,
    };

    await api.post('/events', payload);
    resetEventForm();
    setEventModal(false);
    bumpData();
    playSound('save_item');
    pushToast({ message: 'Evento adicionado ao calendário!', tone: 'success' });
  };

  const handleDeleteEvent = async (ev: CalendarEvent) => {
    await api.del(`/events/${ev.id}`);
    pushToast({
      message: 'Evento movido para a lixeira.',
      undoAction: async () => {
        await api.post(`/trash/events/${ev.id}/restore`);
        bumpData();
      },
    });
    bumpData();
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <motion.button
            type="button"
            whileHover={{ x: -2, scale: 1.05 }}
            whileTap={{ scale: 0.88, x: -4 }}
            transition={IOS_ICON_SPRING}
            aria-label="Mês anterior"
            onClick={() => shiftMonth(-1)}
            className="p-2 rounded-full liquid-glass hover:bg-[var(--surface-2)]"
          >
            <ChevronLeft className="w-4 h-4" />
          </motion.button>
          <h2 className="text-2xl font-display font-bold capitalize">
            {formatMonthFull(month0)} <span className="text-[var(--text-tertiary)] font-normal tabular-nums">{year}</span>
          </h2>
          <motion.button
            type="button"
            whileHover={{ x: 2, scale: 1.05 }}
            whileTap={{ scale: 0.88, x: 4 }}
            transition={IOS_ICON_SPRING}
            aria-label="Próximo mês"
            onClick={() => shiftMonth(1)}
            className="p-2 rounded-full liquid-glass hover:bg-[var(--surface-2)]"
          >
            <ChevronRight className="w-4 h-4" />
          </motion.button>
          {(year !== todayYear || month0 !== todayMonth0) && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.92 }}
              transition={IOS_ICON_SPRING}
              onClick={jumpToToday}
              className="px-3 py-1 rounded-full liquid-glass text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] whitespace-nowrap shrink-0"
            >
              Hoje
            </motion.button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.94 }}
            transition={IOS_ICON_SPRING}
            onClick={() => setHistoryMode((v) => !v)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              historyMode ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent' : 'liquid-glass'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Modo Histórico
          </motion.button>

          <div className="p-1 rounded-full liquid-glass text-xs">
            <SegmentedPills
              groupId="calendar-view-mode"
              value={viewMode}
              onChange={(v) => setViewMode(v)}
              buttonClassName="px-3 py-1"
              options={[
                { value: 'month', label: 'Mês' },
                { value: 'agenda', label: 'Agenda' },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-label="Filtrar categorias"
            className={`p-2 rounded-full liquid-glass ${showFilters ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}
          >
            <Filter className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setEventModal(true)}
            className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Evento
          </button>
        </div>
      </div>

      {/* Monthly Summary + Source Filter Bar */}
      <div className="rounded-[22px] liquid-glass px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="text-[var(--text-tertiary)]">Estudo no mês: </span>
            <strong className="font-mono-tabular">{formatHM(monthStats.studySec)}</strong>
          </div>
          <div>
            <span className="text-[var(--text-tertiary)]">Eventos: </span>
            <strong className="font-mono-tabular text-[var(--accent)]">{monthStats.systemCount}</strong>
          </div>
          <div>
            <span className="text-[var(--text-tertiary)]">Day Off: </span>
            <strong className="font-mono-tabular text-[var(--semantic-info)]">{monthStats.dayOffCount}</strong>
          </div>
        </div>

        <div className="p-1 rounded-full bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] text-xs overflow-x-auto max-w-full no-scrollbar">
          <SegmentedPills
            groupId="calendar-source-filter"
            value={sourceFilter}
            onChange={(id) => setSourceFilter(id)}
            buttonClassName="px-3 py-1"
            options={[
              { value: 'all', label: 'Todos' },
              { value: 'system', label: 'Eventos' },
              { value: 'dayoff', label: 'Day Off' },
            ]}
          />
        </div>
      </div>

      {showFilters && (
        <div className="p-4 rounded-[20px] liquid-glass flex flex-wrap items-center gap-2">
          <span className="text-xs text-[var(--text-secondary)] mr-2">Categorias do sistema:</span>
          {CATEGORIES.map(([key, label]) => {
            const active = selectedCats.length === 0 || selectedCats.includes(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() =>
                  setSelectedCats((prev) =>
                    prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
                  )
                }
                className={`px-3 py-1 rounded-full text-xs border whitespace-nowrap ${
                  active ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-hairline)] text-[var(--text-tertiary)]'
                }`}
              >
                {label}
              </button>
            );
          })}
          {selectedCats.length > 0 && (
            <button type="button" onClick={() => setSelectedCats([])} className="text-xs text-[var(--text-secondary)] underline ml-2">
              Mostrar todas
            </button>
          )}
        </div>
      )}

      {/* Month View */}
      {viewMode === 'month' ? (
        <div className="rounded-[22px] liquid-glass overflow-hidden">
          <div className="grid grid-cols-7 border-b border-[var(--border-hairline)] text-center py-2.5 text-xs text-[var(--text-secondary)]">
            {['seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.', 'dom.'].map((d) => (
              <div key={d} className={d === 'sáb.' || d === 'dom.' ? 'text-[var(--text-tertiary)]' : ''}>{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthCells.map((cell) => {
              const isToday = cell.iso === todayIso;
              const dayEvents = filteredEvents.filter((ev) => cell.iso >= ev.start_date && cell.iso <= ev.end_date);
              const studySec = studyMap.get(cell.iso) ?? 0;
              const essayCount = essayMap.get(cell.iso) ?? 0;
              const examCount = examMap.get(cell.iso) ?? 0;
              const dayOff = dayOffMap.get(cell.iso);
              const heatLvl = getHeatmapLevel(studySec);

              const cellStyle = historyMode
                ? { backgroundColor: HEAT_VARS[heatLvl] }
                : dayOff
                  ? { backgroundColor: 'rgba(77, 163, 255, 0.08)' }
                  : undefined;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setDayDrawerDate(cell.iso)}
                  style={cellStyle}
                  className={`min-h-[104px] p-1.5 border-b border-r border-[var(--border-hairline)] text-left flex flex-col gap-1 transition-colors hover:bg-[var(--surface-2)]/70 ${
                    !cell.inMonth ? 'opacity-35' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-mono-tabular w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        isToday ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    {dayOff ? (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wide text-[var(--semantic-info)] bg-[var(--semantic-info)]/15 px-1.5 py-0.5 rounded-full">
                        <Coffee className="w-2.5 h-2.5" /> OFF
                      </span>
                    ) : historyMode && studySec > 0 ? (
                      <span className="text-[10px] font-mono-tabular font-semibold">{formatHM(studySec)}</span>
                    ) : null}
                  </div>

                  {historyMode ? (
                    <div className="mt-auto space-y-0.5 text-[10px]">
                      {dayOff && <div className="text-[var(--semantic-info)] font-medium">Day Off</div>}
                      {essayCount > 0 && <div className="text-[#EC407A] font-medium">{essayCount} redação</div>}
                      {examCount > 0 && <div className="text-[#4DA3FF] font-medium">{examCount} simulado</div>}
                    </div>
                  ) : (
                    <div className="space-y-1 overflow-hidden">
                      {dayOff && sourceFilter === 'dayoff' && (
                        <div className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate bg-[var(--semantic-info)]/15 text-[var(--semantic-info)]">
                          {dayOff.note || 'Dia de descanso'}
                        </div>
                      )}
                      {dayEvents.slice(0, 3).map((ev) => (
                        <div
                          key={ev.id}
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate flex items-center gap-1"
                          style={{
                            backgroundColor: `${ev.color}28`,
                            color: ev.color,
                          }}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-[4px] flex items-center justify-center text-[8px] font-bold shrink-0"
                            style={{
                              backgroundColor: ev.color,
                              color: '#FFFFFF',
                            }}
                          >
                            E
                          </span>
                          <span className="truncate">{ev.title}</span>
                        </div>
                      ))}
                      {dayEvents.length > 3 && (
                        <div className="text-[10px] text-[var(--text-tertiary)] px-1 font-mono-tabular">+{dayEvents.length - 3}</div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-[22px] liquid-glass divide-y divide-[var(--border-hairline)]">
          {sourceFilter === 'dayoff' ? (
            calData.dayOffs.length === 0 ? (
              <p className="p-8 text-center text-sm text-[var(--text-tertiary)]">
                Nenhum Day Off registrado neste período. Clique em um dia no modo Mês para marcar descanso.
              </p>
            ) : (
              calData.dayOffs.map((dOff) => (
                <button
                  key={dOff.date}
                  type="button"
                  onClick={() => setDayDrawerDate(dOff.date)}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-2)]/50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[var(--semantic-info)]/15 text-[var(--semantic-info)] flex items-center justify-center shrink-0">
                      <Coffee className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">Day Off · {formatDateBR(dOff.date)}</div>
                      <div className="text-xs text-[var(--text-secondary)] truncate">
                        {dOff.note || 'Dia de descanso programado (sequência protegida)'}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[var(--accent)] shrink-0">Gerenciar</span>
                </button>
              ))
            )
          ) : filteredEvents.length === 0 && (sourceFilter !== 'all' || calData.dayOffs.length === 0) ? (
            <p className="p-8 text-center text-sm text-[var(--text-tertiary)]">Nenhum evento encontrado para este filtro no mês.</p>
          ) : (
            <>
              {sourceFilter === 'all' &&
                calData.dayOffs.map((dOff) => (
                  <button
                    key={`off-${dOff.date}`}
                    type="button"
                    onClick={() => setDayDrawerDate(dOff.date)}
                    className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface-2)]/50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-[var(--semantic-info)]/15 text-[var(--semantic-info)] flex items-center justify-center shrink-0">
                        <Coffee className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold flex items-center gap-2">
                          <span>Day Off — Descanso</span>
                          <span className="px-2 py-0.5 rounded-full bg-[var(--semantic-info)]/15 text-[var(--semantic-info)] text-[10px] font-semibold">
                            Sequência protegida
                          </span>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] truncate">
                          {formatDateBR(dOff.date)}
                          {dOff.note ? ` · ${dOff.note}` : ''}
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              {filteredEvents.map((ev) => (
                <div key={ev.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0"
                      style={{
                        backgroundColor: `${ev.color}24`,
                        color: ev.color,
                      }}
                    >
                      <CalendarIcon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold flex flex-wrap items-center gap-2">
                        <span className="truncate">{ev.title}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-semibold shrink-0">
                          {CATEGORY_LABELS[ev.category] || ev.category}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] font-mono-tabular">
                        {formatDateBR(ev.start_date)}
                        {ev.start_time ? ` às ${ev.start_time}` : ''}
                      </div>
                    </div>
                  </div>
                  {ev.category !== 'feriados' && (
                    <button
                      type="button"
                      aria-label={`Excluir ${ev.title}`}
                      onClick={() => handleDeleteEvent(ev)}
                      className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* Próximos eventos strip */}
      <div className="rounded-[22px] liquid-glass p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">Próximos eventos</span>
          <span className="text-[11px] text-[var(--text-tertiary)]">Clique em qualquer dia do mês para ver horas ou marcar Day Off</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {calData.upcomingEvents.slice(0, 3).map((ev) => (
            <button
              key={ev.id}
              type="button"
              onClick={() => setDayDrawerDate(ev.start_date)}
              className="text-left p-3 rounded-xl bg-[var(--surface-2)]/80 hover:bg-[var(--surface-3)] flex items-center justify-between gap-2 transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: `${ev.color}24`,
                    color: ev.color,
                  }}
                >
                  E
                </span>
                <span className="text-xs font-medium truncate">{ev.title}</span>
              </span>
              <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] shrink-0">{formatDateBR(ev.start_date).slice(0, 5)}</span>
            </button>
          ))}
          {calData.upcomingEvents.length === 0 && (
            <p className="text-xs text-[var(--text-tertiary)] col-span-3 py-1">Nenhum evento futuro agendado.</p>
          )}
        </div>
      </div>

      {/* Event Creation Modal */}
      <SpringModal
        open={eventModal}
        onClose={() => setEventModal(false)}
        ariaLabel="Novo evento"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleCreateEventSubmit} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Novo evento</h3>
            <button type="button" aria-label="Fechar novo evento" onClick={() => setEventModal(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Título</label>
            <input type="text" required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Início</label>
              <LiquidDatePicker
                required
                ariaLabel="Data de início"
                value={evStart}
                onChange={(iso) => {
                  setEvStart(iso);
                  if (evEnd < iso) setEvEnd(iso);
                }}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Fim</label>
              <LiquidDatePicker
                required
                ariaLabel="Data de fim"
                min={evStart}
                value={evEnd}
                onChange={(iso) => setEvEnd(iso)}
                className="w-full"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={evAllDay} onChange={(e) => setEvAllDay(e.target.checked)} />
              Dia inteiro
            </label>
            {!evAllDay && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Hora início</label>
                  <LiquidTimePicker
                    required
                    ariaLabel="Hora início"
                    value={evStartTime}
                    onChange={setEvStartTime}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Hora fim</label>
                  <LiquidTimePicker
                    required
                    ariaLabel="Hora fim"
                    value={evEndTime}
                    onChange={setEvEndTime}
                    className="w-full"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Categoria</label>
            <LiquidSelect
              ariaLabel="Categoria do evento"
              value={evCategory}
              onChange={(v) => setEvCategory(v as CalendarEvent['category'])}
              options={CATEGORIES.filter(([k]) => k !== 'feriados').map(([k, lbl]) => ({
                value: k,
                label: lbl,
              }))}
              className="w-full"
            />
          </div>

          <ColorPicker
            label="Cor do evento"
            value={evColor}
            onChange={setEvColor}
            presets={SUBJECT_COLOR_PALETTE.slice(0, 8)}
          />

          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Observações (opcional)</label>
            <textarea rows={2} value={evNotes} onChange={(e) => setEvNotes(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-2.5 text-xs" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEventModal(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Salvar</button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
