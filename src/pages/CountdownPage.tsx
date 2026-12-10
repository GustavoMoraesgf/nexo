import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Flag,
  Hourglass,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { SUBJECT_COLOR_PALETTE, computeStudyDay, formatDateBR } from '../shared/rules';
import type { DDay } from '../shared/types';
import { LiquidDatePicker } from '../components/LiquidDatePicker';
import { SpringModal } from '../components/MotionPrimitives';
import { CountdownPresetsManager } from '../components/CountdownPresetsManager';

type CountdownFilter = 'all' | 'upcoming' | 'pinned' | 'past';

const WEEKDAYS_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

function parseTargetLocalStart(isoDate: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getCountdownMetrics(isoDate: string, todayIso: string, nowMs: number) {
  const target = parseTargetLocalStart(isoDate);
  const today = parseTargetLocalStart(todayIso);
  if (!target || !today) {
    return {
      daysLeft: 0,
      isToday: false,
      isPast: false,
      hhmmss: '00:00:00',
      weekday: '',
      statusLabel: 'Data inválida',
    };
  }

  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  const weekday = WEEKDAYS_PT[target.getDay()] ?? '';
  const isToday = diffDays === 0;
  const isPast = diffDays < 0;

  let remSec = Math.max(0, Math.floor((target.getTime() - nowMs) / 1000));
  if (isToday) {
    const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    remSec = Math.max(0, Math.floor((endOfToday.getTime() - nowMs) / 1000));
  }
  const h = Math.floor((remSec % 86400) / 3600);
  const min = Math.floor((remSec % 3600) / 60);
  const sec = remSec % 60;
  const hhmmss = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;

  const statusLabel = isToday
    ? 'É hoje'
    : diffDays === 1
      ? 'Amanhã'
      : diffDays > 1
        ? `${diffDays} dias`
        : diffDays === -1
          ? 'Ontem'
          : `Há ${Math.abs(diffDays)} dias`;

  return {
    daysLeft: diffDays,
    isToday,
    isPast,
    hhmmss,
    weekday,
    statusLabel,
  };
}

export function CountdownPage() {
  const { ddays, countdownPresets, currentUser, metaLoaded, refreshMeta, bumpData, pushToast, settings } =
    useAppStore();
  const isAdmin = currentUser?.role === 'admin';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<CountdownFilter>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [presetsModalOpen, setPresetsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<DDay | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formColor, setFormColor] = useState('#FF7A1F');
  const [formPinned, setFormPinned] = useState(true);
  const [formPresetKey, setFormPresetKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const rolloverHour = Number(settings.rolloverHour ?? 5);
  const todayIso = useMemo(() => computeStudyDay(nowMs, rolloverHour), [nowMs, rolloverHour]);

  const openCreateModal = (prefill?: {
    title?: string;
    date?: string;
    color?: string;
    pinned?: boolean;
    presetKey?: string | null;
  }) => {
    setEditingItem(null);
    setFormTitle(prefill?.title ?? '');
    setFormDate(prefill?.date ?? todayIso);
    setFormColor(prefill?.color ?? '#FF7A1F');
    setFormPinned(prefill?.pinned ?? true);
    setFormPresetKey(prefill?.presetKey ?? null);
    setModalOpen(true);
  };

  const openEditModal = (item: DDay) => {
    setEditingItem(item);
    setFormTitle(item.title);
    setFormDate(item.date);
    setFormColor(item.color || '#FF7A1F');
    setFormPinned(Number(item.pinned) === 1);
    setFormPresetKey(item.preset_key ?? null);
    setModalOpen(true);
  };

  useEffect(() => {
    const onNewDday = (e: Event) => {
      const detail = (e as CustomEvent<{ title?: string; date?: string }>).detail;
      openCreateModal({
        title: typeof detail?.title === 'string' ? detail.title : '',
        date: typeof detail?.date === 'string' ? detail.date : todayIso,
      });
    };
    window.addEventListener('enemhub:new-dday', onNewDday);
    return () => window.removeEventListener('enemhub:new-dday', onNewDday);
  }, [todayIso]);

  const enrichedItems = useMemo(() => {
    return [...ddays]
      .map((item) => ({
        item,
        metrics: getCountdownMetrics(item.date, todayIso, nowMs),
      }))
      .sort((a, b) => {
        if (a.metrics.isPast !== b.metrics.isPast) return a.metrics.isPast ? 1 : -1;
        if (Number(b.item.pinned) !== Number(a.item.pinned)) {
          return Number(b.item.pinned) - Number(a.item.pinned);
        }
        return a.metrics.isPast
          ? b.metrics.daysLeft - a.metrics.daysLeft
          : a.metrics.daysLeft - b.metrics.daysLeft;
      });
  }, [ddays, todayIso, nowMs]);

  const featuredUpcoming = useMemo(
    () => enrichedItems.find((entry) => !entry.metrics.isPast) ?? null,
    [enrichedItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedItems.filter(({ item, metrics }) => {
      if (filter === 'upcoming' && metrics.isPast) return false;
      if (filter === 'pinned' && Number(item.pinned) !== 1) return false;
      if (filter === 'past' && !metrics.isPast) return false;
      if (q && !item.title.toLowerCase().includes(q) && !formatDateBR(item.date).includes(q)) {
        return false;
      }
      return true;
    });
  }, [enrichedItems, filter, searchQuery]);

  const counts = useMemo(() => {
    const upcoming = enrichedItems.filter((e) => !e.metrics.isPast).length;
    const pinned = enrichedItems.filter((e) => Number(e.item.pinned) === 1).length;
    const past = enrichedItems.filter((e) => e.metrics.isPast).length;
    return { all: enrichedItems.length, upcoming, pinned, past };
  }, [enrichedItems]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = formTitle.trim();
    if (!title || !formDate) {
      pushToast({ message: 'Informe o nome e a data do evento.', tone: 'warning' });
      return;
    }
    setSaving(true);
    try {
      if (editingItem) {
        await api.patch(`/ddays/${editingItem.id}`, {
          title,
          date: formDate,
          color: formColor,
          pinned: formPinned,
        });
        pushToast({ message: 'Evento atualizado!', tone: 'success' });
      } else {
        await api.post('/ddays', {
          title,
          date: formDate,
          color: formColor,
          pinned: formPinned,
          preset_key: formPresetKey,
        });
        pushToast({ message: 'Contagem regressiva adicionada!', tone: 'success' });
      }
      await refreshMeta();
      bumpData();
      setModalOpen(false);
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (item: DDay) => {
    const nextPinned = Number(item.pinned) !== 1;
    try {
      await api.patch(`/ddays/${item.id}`, { pinned: nextPinned });
      await refreshMeta();
      bumpData();
      pushToast({
        message: nextPinned ? 'Evento fixado em destaque.' : 'Evento desafixado.',
        tone: 'info',
      });
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  const handleDelete = async (item: DDay) => {
    try {
      await api.del(`/ddays/${item.id}`);
      await refreshMeta();
      bumpData();
      pushToast({ message: `"${item.title}" removido.`, tone: 'info' });
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  if (!metaLoaded) {
    return (
      <div className="space-y-6">
        <div className="h-16 rounded-[20px] liquid-glass" />
        <div className="h-36 rounded-[20px] liquid-glass" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-32 rounded-[20px] liquid-glass" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight flex items-center gap-2.5">
            <Hourglass className="w-6 h-6 text-[var(--accent)] shrink-0" />
            <span>Contagem Regressiva</span>
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
            Adicione provas do ENEM, UNIRV, UFG, FUVEST e compromissos importantes para acompanhar os prazos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setPresetsModalOpen(true)}
              className="px-3.5 py-2 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Gerenciar prefixos</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo evento</span>
          </button>
        </div>
      </div>

      {/* Featured Next Upcoming Countdown */}
      {featuredUpcoming && (
        <div className="rounded-[20px] liquid-glass p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: featuredUpcoming.item.color || '#FF7A1F' }}
                />
                <span>Próximo prazo em destaque</span>
                {Number(featuredUpcoming.item.pinned) === 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--accent)] font-medium">Fixado</span>
                  </>
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-display font-bold truncate">
                {featuredUpcoming.item.title}
              </h2>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>{formatDateBR(featuredUpcoming.item.date)}</span>
                {featuredUpcoming.metrics.weekday && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{featuredUpcoming.metrics.weekday}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-5 shrink-0">
              <div className="text-left md:text-right">
                <div className="text-3xl sm:text-4xl font-display font-bold font-mono-tabular text-[var(--accent)] leading-none">
                  {featuredUpcoming.metrics.statusLabel}
                </div>
                <div className="text-xs font-mono-tabular text-[var(--text-secondary)] mt-1.5">
                  {featuredUpcoming.metrics.isToday
                    ? `Restam ${featuredUpcoming.metrics.hhmmss} hoje`
                    : `${featuredUpcoming.metrics.hhmmss} até a data`}
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditModal(featuredUpcoming.item)}
                  aria-label="Editar evento em destaque"
                  className="p-2 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Presets + Search & Filter Toolbar */}
      <div className="rounded-[20px] liquid-glass p-4 space-y-3">
        {(countdownPresets.length > 0 || isAdmin) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Modelos rápidos para adicionar
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {countdownPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    openCreateModal({
                      title: preset.title,
                      date: preset.default_date ?? todayIso,
                      color: preset.color,
                      pinned: Number(preset.pinned_default) === 1,
                      presetKey: preset.preset_key,
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: preset.color }} />
                  <span>{preset.label}</span>
                </button>
              ))}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setPresetsModalOpen(true)}
                  className="px-3 py-1.5 rounded-lg border border-dashed border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium text-[var(--accent)] transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Editar prefixos</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="pt-2 border-t border-[var(--border-hairline)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar evento ou data..."
              aria-label="Buscar evento na contagem regressiva"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] overflow-x-auto">
            {(
              [
                ['all', `Todos (${counts.all})`],
                ['upcoming', `Próximos (${counts.upcoming})`],
                ['pinned', `Fixados (${counts.pinned})`],
                ['past', `Encerrados (${counts.past})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Countdown Events List */}
      {enrichedItems.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-8 text-center space-y-3">
          <Flag className="w-8 h-8 text-[var(--accent)] mx-auto opacity-85" />
          <div className="space-y-1">
            <h2 className="text-base font-display font-semibold">Nenhuma contagem regressiva cadastrada</h2>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Cadastre datas de provas como ENEM, UNIRV, UFG, FUVEST, simulados ou prazos pessoais para acompanhar tudo aqui e na tela inicial.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Adicionar primeiro evento</span>
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-8 text-center space-y-2">
          <p className="text-sm text-[var(--text-secondary)]">Nenhum evento encontrado neste filtro.</p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setSearchQuery('');
            }}
            className="text-xs text-[var(--accent)] hover:underline font-medium"
          >
            Limpar filtros
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map(({ item, metrics }) => {
            const isPinned = Number(item.pinned) === 1;
            return (
              <div
                key={item.id}
                className={`rounded-[20px] liquid-glass p-5 flex flex-col justify-between gap-4 ${
                  metrics.isPast ? 'opacity-70' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[var(--text-tertiary)]">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color || '#FF7A1F' }}
                      />
                      <span className="font-mono-tabular">{formatDateBR(item.date)}</span>
                      {metrics.weekday && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{metrics.weekday}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-display font-semibold text-[var(--text-primary)] truncate">
                      {item.title}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTogglePin(item)}
                    title={isPinned ? 'Remover destaque' : 'Fixar na tela inicial'}
                    aria-label={isPinned ? `Desafixar ${item.title}` : `Fixar ${item.title}`}
                    className={`p-2 rounded-full transition-colors shrink-0 ${
                      isPinned
                        ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <div className="pt-3 border-t border-[var(--border-hairline)]/60 flex items-end justify-between gap-3">
                  <div>
                    <div
                      className={`text-2xl font-display font-bold font-mono-tabular leading-none ${
                        metrics.isToday
                          ? 'text-[var(--semantic-warning)]'
                          : metrics.isPast
                            ? 'text-[var(--text-tertiary)]'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {metrics.statusLabel}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-tertiary)] mt-1">
                      {metrics.isPast
                        ? 'Prazo encerrado'
                        : metrics.isToday
                          ? `Faltam ${metrics.hhmmss}`
                          : `${metrics.hhmmss} restantes`}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      aria-label={`Editar ${item.title}`}
                      className="p-2 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      aria-label={`Excluir ${item.title}`}
                      className="p-2 rounded-full text-[var(--text-secondary)] hover:text-[var(--semantic-error)] hover:bg-[var(--surface-2)] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Countdown Modal */}
      <SpringModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel={editingItem ? 'Editar contagem regressiva' : 'Nova contagem regressiva'}
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-semibold">
              {editingItem ? 'Editar contagem regressiva' : 'Nova contagem regressiva'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Adicione provas, vestibulares ou compromissos importantes.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar modal"
            onClick={() => setModalOpen(false)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {!editingItem && countdownPresets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {countdownPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setFormTitle(preset.title);
                    setFormColor(preset.color);
                    setFormPinned(Number(preset.pinned_default) === 1);
                    setFormPresetKey(preset.preset_key);
                    if (preset.default_date) setFormDate(preset.default_date);
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                    formPresetKey === preset.preset_key
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border-[var(--border-hairline)]'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: preset.color }} />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Nome do evento ou prova
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Ex: Prova UNIRV Medicina, ENEM 1º dia..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Data do evento
            </label>
            <LiquidDatePicker
              required
              ariaLabel="Data do evento"
              value={formDate}
              onChange={(iso) => setFormDate(iso)}
              className="w-full"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Cor de identificação
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {SUBJECT_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Cor ${hex}`}
                  onClick={() => setFormColor(hex)}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    formColor === hex
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)] scale-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={formPinned}
              onChange={(e) => setFormPinned(e.target.checked)}
              className="accent-[var(--accent)] w-4 h-4"
            />
            <span>Fixar em destaque no widget da tela inicial</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--surface-2)] whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? 'Salvando...' : editingItem ? 'Salvar alterações' : 'Adicionar'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Admin Global Presets Manager Modal */}
      {isAdmin && (
        <SpringModal
          open={presetsModalOpen}
          onClose={() => setPresetsModalOpen(false)}
          ariaLabel="Gerenciar prefixos globais da contagem regressiva"
          panelClassName="w-full max-w-3xl rounded-[24px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-center justify-end">
            <button
              type="button"
              aria-label="Fechar gerenciador de prefixos"
              onClick={() => setPresetsModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <CountdownPresetsManager compact />
        </SpringModal>
      )}
    </div>
  );
}
