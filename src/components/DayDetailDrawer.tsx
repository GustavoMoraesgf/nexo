import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, Clock, CheckCircle2, FileText, ClipboardCheck, Calendar as CalIcon, Trash2, Plus, Coffee } from 'lucide-react';
import { api } from '../lib/api';
import { formatHMS, formatLongDayTitle } from '../shared/rules';
import { useAppStore } from '../stores/useAppStore';
import { IOS_SHEET_SPRING } from './motionConfig';
import { LiquidSelect } from './LiquidSelect';
import { LiquidTimePicker } from './LiquidTimePicker';
import type { DayOff, Subject } from '../shared/types';

interface DayDetailPayload {
  date: string;
  total_sec: number;
  by_subject: Array<{ subject_id: number; name: string; color: string; total_sec: number }>;
  sessions: Array<{
    id: number;
    subject_id: number;
    subject_name: string;
    subject_color: string;
    started_at: number;
    ended_at: number;
    duration_sec: number;
    note: string | null;
  }>;
  grid: Array<{
    hour: number;
    label: string;
    slots: Array<{
      slotIndex: number;
      timeRange: string;
      subjectId: number | null;
      subjectName: string | null;
      color: string | null;
      minutes: number;
      sessionId: number | null;
    }>;
  }>;
  tasks: Array<{ id: number; title: string; subject_name: string; subject_color: string; done: number }>;
  essays: Array<{ id: number; theme: string; total: number | null; status: string }>;
  exams: Array<{ id: number; name: string; status: string; correct: number; questions: number; annulled?: number }>;
  events: Array<{ id: number; title: string; color: string; category: string }>;
  dayOff: DayOff | null;
}

export function DayDetailDrawer() {
  const { dayDrawerDate, setDayDrawerDate, navigate, pushToast, bumpData, dataVersion } = useAppStore();
  const [data, setData] = useState<DayDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [manualSubId, setManualSubId] = useState<number>(0);
  const [manualStart, setManualStart] = useState('08:00');
  const [manualEnd, setManualEnd] = useState('09:00');
  const [manualNote, setManualNote] = useState('');
  const [dayOffNote, setDayOffNote] = useState('');
  const [savingDayOff, setSavingDayOff] = useState(false);

  useEffect(() => {
    if (!dayDrawerDate) return;
    setLoading(true);
    Promise.all([
      api.get<DayDetailPayload>(`/stats/day/${dayDrawerDate}`),
      api.get<Subject[]>('/subjects'),
    ])
      .then(([res, subs]) => {
        setData(res);
        setDayOffNote(res.dayOff?.note ?? '');
        setSubjects(subs);
        if (subs[0] && !manualSubId) setManualSubId(subs[0].id);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [dayDrawerDate, dataVersion]);

  const isDayOff = Boolean(data?.dayOff);

  const handleToggleDayOff = async () => {
    if (!dayDrawerDate) return;
    setSavingDayOff(true);
    try {
      if (isDayOff) {
        await api.del(`/day-offs/${dayDrawerDate}`);
        pushToast({ message: 'DAY OFF removido deste dia.', tone: 'info' });
      } else {
        await api.put(`/day-offs/${dayDrawerDate}`, { note: dayOffNote.trim() || null });
        pushToast({ message: 'DAY OFF marcado! Sua sequência de estudos fica protegida.', tone: 'success' });
      }
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setSavingDayOff(false);
    }
  };

  const handleSaveDayOffNote = async () => {
    if (!isDayOff || !dayDrawerDate) return;
    setSavingDayOff(true);
    try {
      await api.put(`/day-offs/${dayDrawerDate}`, { note: dayOffNote.trim() || null });
      pushToast({ message: 'Motivo do DAY OFF atualizado.', tone: 'success' });
      bumpData();
    } finally {
      setSavingDayOff(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualSubId || !dayDrawerDate) return;
    const [y, m, d] = dayDrawerDate.split('-').map(Number);
    const [sh, sm] = manualStart.split(':').map(Number);
    const [eh, em] = manualEnd.split(':').map(Number);
    const startDt = new Date(y, m - 1, d, sh, sm, 0, 0);
    const endDt = new Date(y, m - 1, d, eh, em, 0, 0);
    if (endDt <= startDt) endDt.setDate(endDt.getDate() + 1);

    try {
      await api.post('/sessions', {
        subject_id: manualSubId,
        started_at: startDt.getTime(),
        ended_at: endDt.getTime(),
        note: manualNote || null,
      });
      pushToast({ message: 'Sessão manual registrada!', tone: 'success' });
      setShowManualForm(false);
      setManualNote('');
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  const handleDeleteSession = async (id: number) => {
    await api.del(`/sessions/${id}`);
    pushToast({
      message: 'Sessão movida para a lixeira.',
      undoAction: async () => {
        await api.post(`/trash/study_sessions/${id}/restore`);
        bumpData();
      },
    });
    bumpData();
  };

  useEffect(() => {
    if (!dayDrawerDate || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDayDrawerDate(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [dayDrawerDate, setDayDrawerDate]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {dayDrawerDate && (
        <motion.div
          key="day-detail-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setDayDrawerDate(null)}
          className="fixed inset-0 z-[80] flex justify-end liquid-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Resumo do dia"
        >
          <motion.div
            key="day-detail-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={IOS_SHEET_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] h-full liquid-modal rounded-none border-y-0 border-r-0 flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold capitalize truncate">{formatLongDayTitle(dayDrawerDate)}</h2>
                <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                  Total estudado: {formatHMS(data?.total_sec ?? 0)}
                </p>
              </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> Tempo manual
            </button>
            <button
              type="button"
              aria-label="Fechar painel do dia"
              onClick={() => setDayDrawerDate(null)}
              className="p-2 rounded-full hover:bg-[var(--surface-2)] text-[var(--text-secondary)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* DAY OFF (Descanso Programado) */}
          <div
            className={`rounded-2xl p-3.5 border transition-colors space-y-2.5 ${
              isDayOff
                ? 'bg-[#38BDF8]/14 border-[#38BDF8]/45'
                : 'bg-[var(--surface-2)]/75 border-[var(--border-hairline)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    isDayOff ? 'bg-[#38BDF8]/25 text-[#38BDF8]' : 'bg-[var(--surface-1)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Coffee className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <span>DAY OFF (Descanso)</span>
                    {isDayOff && (
                      <span className="px-2 py-0.5 rounded-full bg-[#38BDF8]/25 text-[#38BDF8] text-[10px] font-semibold">
                        Ativo
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isDayOff
                      ? 'Dia reservado para descanso — não quebra sua sequência!'
                      : 'Marque este dia como descanso para preservar sua sequência.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingDayOff}
                onClick={handleToggleDayOff}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                  isDayOff
                    ? 'bg-[var(--surface-1)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:text-[var(--semantic-error)]'
                    : 'bg-[#0EA5E9] text-white hover:opacity-90'
                }`}
              >
                {isDayOff ? 'Remover Day Off' : 'Marcar DAY OFF'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={dayOffNote}
                onChange={(e) => setDayOffNote(e.target.value)}
                placeholder="Motivo opcional (ex.: Domingo livre, viagem, recuperação)..."
                className="flex-1 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs"
              />
              {isDayOff && (
                <button
                  type="button"
                  disabled={savingDayOff}
                  onClick={handleSaveDayOffNote}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium hover:border-[var(--accent)]"
                >
                  Salvar nota
                </button>
              )}
            </div>
          </div>

          {showManualForm && (
            <form onSubmit={handleSaveManual} className="p-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] space-y-3">
              <div className="text-sm font-semibold">Adicionar sessão manual</div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Matéria</label>
                <LiquidSelect
                  ariaLabel="Matéria da sessão manual"
                  value={manualSubId}
                  onChange={(v) => setManualSubId(Number(v))}
                  options={subjects.map((s) => ({ value: s.id, label: s.name, dotColor: s.color }))}
                  className="w-full bg-[var(--surface-1)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Início</label>
                  <LiquidTimePicker
                    required
                    ariaLabel="Horário de início"
                    value={manualStart}
                    onChange={setManualStart}
                    className="w-full bg-[var(--surface-1)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Fim</label>
                  <LiquidTimePicker
                    required
                    ariaLabel="Horário de fim"
                    value={manualEnd}
                    onChange={setManualEnd}
                    className="w-full bg-[var(--surface-1)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Nota (opcional)</label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="O que você estudou?"
                  className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowManualForm(false)} className="px-3 py-1.5 text-xs rounded-full border border-[var(--border-hairline)]">
                  Cancelar
                </button>
                <button type="submit" className="px-4 py-1.5 text-xs font-medium rounded-full bg-[var(--accent)] text-[var(--accent-fg)]">
                  Salvar sessão
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-24 rounded-2xl bg-[var(--surface-2)]" />
              <div className="h-48 rounded-2xl bg-[var(--surface-2)]" />
            </div>
          ) : data ? (
            <>
              {/* Matérias estudadas */}
              <section>
                <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-2.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> Tempo por matéria
                </h3>
                {data.by_subject.length === 0 ? (
                  <p className="text-sm text-[var(--text-tertiary)]">Nenhuma sessão registrada neste dia.</p>
                ) : (
                  <div className="space-y-2">
                    {data.by_subject.map((s) => (
                      <div key={s.subject_id} className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                          <span>{s.name}</span>
                        </div>
                        <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">{formatHMS(s.total_sec)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Grade de horas 24x6 (10 min cada) */}
              <section>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">Grade de horas (10 em 10 min)</h3>
                  {selectedSlot && <span className="text-xs text-[var(--accent)] font-medium">{selectedSlot}</span>}
                </div>
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)] p-3 space-y-1">
                  {data.grid.map((row) => (
                    <div key={row.hour} className="flex items-center gap-2">
                      <span className="w-5 text-right text-[10px] font-mono-tabular text-[var(--text-tertiary)]">{row.label}</span>
                      <div className="grid grid-cols-6 gap-1 flex-1">
                        {row.slots.map((slot) => (
                          <button
                            key={slot.slotIndex}
                            type="button"
                            title={slot.subjectName ? `${slot.timeRange} · ${slot.subjectName}` : slot.timeRange}
                            onClick={() =>
                              setSelectedSlot(
                                slot.subjectName ? `${slot.timeRange} · ${slot.subjectName}` : `${slot.timeRange} · Sem registro`
                              )
                            }
                            className="h-3 rounded-[3px] transition-opacity hover:opacity-80"
                            style={{
                              backgroundColor: slot.color ?? 'var(--surface-3)',
                              opacity: slot.color ? 0.95 : 0.45,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Sessões do dia */}
              {data.sessions.length > 0 && (
                <section>
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-2">Sessões registradas</h3>
                  <div className="space-y-2">
                    {data.sessions.map((s) => (
                      <div key={s.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.subject_color }} />
                            <span className="truncate">{s.subject_name}</span>
                            <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">{formatHMS(s.duration_sec)}</span>
                          </div>
                          {s.note && <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{s.note}</p>}
                        </div>
                        <button
                          type="button"
                          aria-label={`Excluir sessão ${s.id}`}
                          onClick={() => handleDeleteSession(s.id)}
                          className="p-1.5 text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Tarefas, Redações, Simulados, Eventos */}
              {(data.tasks.length > 0 || data.essays.length > 0 || data.exams.length > 0 || data.events.length > 0) && (
                <section className="space-y-3">
                  {data.tasks.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Tarefas ({data.tasks.filter((t) => t.done).length}/{data.tasks.length})
                      </h3>
                      <div className="space-y-1">
                        {data.tasks.map((t) => (
                          <div key={t.id} className="text-sm flex items-center gap-2">
                            <span className="w-1.5 h-4 rounded-full" style={{ backgroundColor: t.subject_color }} />
                            <span className={t.done ? 'line-through text-[var(--text-tertiary)]' : ''}>{t.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {data.essays.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" /> Redações
                      </h3>
                      {data.essays.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => { setDayDrawerDate(null); navigate(`/redacoes`); }}
                          className="w-full text-left text-sm px-3 py-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex justify-between"
                        >
                          <span className="truncate">{e.theme}</span>
                          <span className="font-mono-tabular font-semibold text-[var(--accent)]">{e.total ?? '—'}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {data.exams.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                        <ClipboardCheck className="w-3.5 h-3.5" /> Simulados
                      </h3>
                      {data.exams.map((ex) => (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => { setDayDrawerDate(null); navigate(`/simulados/${ex.id}`); }}
                          className="w-full text-left text-sm px-3 py-2 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex justify-between"
                        >
                          <span className="truncate">{ex.name}</span>
                          <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                            {ex.status === 'done' ? `${ex.correct}/${ex.questions}` : 'Agendado'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {data.events.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                        <CalIcon className="w-3.5 h-3.5" /> Eventos
                      </h3>
                      <div className="space-y-1">
                        {data.events.map((ev) => (
                          <div key={ev.id} className="text-sm flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ev.color }} />
                            <span>{ev.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </>
          ) : null}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
