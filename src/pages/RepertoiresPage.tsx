import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Copy,
  Edit3,
  FileText,
  Layers,
  Plus,
  Quote,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { ColorPicker } from '../components/ColorPicker';
import { LiquidSelect } from '../components/LiquidSelect';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { useAppStore } from '../stores/useAppStore';
import {
  REPERTOIRE_CATEGORY_LABELS,
  SUBJECT_COLOR_PALETTE,
  computeStudyDay,
  formatDateBR,
} from '../shared/rules';
import type { Axis, Book, Repertoire, RepertoireCategory } from '../shared/types';

type RepertoireTab = 'axes' | 'srs' | 'suggest' | 'usage';

interface EssaysByAxisStats {
  byAxis: Array<{
    axis_id: number;
    name: string;
    color: string;
    essaysCount: number;
    gradedCount: number;
    repertoiresCount: number;
    avgNormalizedPct: number | null;
    avgEnemTotal: number | null;
    avgC2: number | null;
    lastDoneDate: string | null;
  }>;
  unclassifiedCount: number;
  c2Impact: {
    withRepCount: number;
    withoutRepCount: number;
    avgWithRepC2: number | null;
    avgWithoutRepC2: number | null;
    deltaC2: number | null;
  };
}

export function RepertoiresPage() {
  const { route, navigate, settings, pushToast, bumpData, dataVersion } = useAppStore();
  const [tab, setTab] = useState<RepertoireTab>('axes');
  const [axes, setAxes] = useState<Axis[]>([]);
  const [repertoires, setRepertoires] = useState<Repertoire[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [axisStats, setAxisStats] = useState<EssaysByAxisStats | null>(null);
  const [selectedAxisId, setSelectedAxisId] = useState<number>(0);
  const [searchQ, setSearchQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Axis Modal
  const [axisModalOpen, setAxisModalOpen] = useState(false);
  const [editingAxis, setEditingAxis] = useState<Axis | null>(null);
  const [axName, setAxName] = useState('');
  const [axColor, setAxColor] = useState('#2563EB');
  const [axDesc, setAxDesc] = useState('');
  const [axKeywords, setAxKeywords] = useState('');
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicHint, setNewTopicHint] = useState('ENEM');

  // Repertoire Modal
  const [repModalOpen, setRepModalOpen] = useState(false);
  const [editingRep, setEditingRep] = useState<Repertoire | null>(null);
  const [rTitle, setRTitle] = useState('');
  const [rAuthor, setRAuthor] = useState('');
  const [rCategory, setRCategory] = useState<RepertoireCategory>('filosofo');
  const [rAxisId, setRAxisId] = useState<number>(0);
  const [rBookId, setRBookId] = useState<string>('');
  const [rSummary, setRSummary] = useState('');
  const [rHowToApply, setRHowToApply] = useState('');
  const [rTags, setRTags] = useState('');

  // SRS State
  const [srsIncludeAll, setSrsIncludeAll] = useState(false);
  const [srsRevealed, setSrsRevealed] = useState(false);

  // Suggestor State
  const [suggestTheme, setSuggestTheme] = useState('');
  const [suggestTags, setSuggestTags] = useState('');
  const [suggestResult, setSuggestResult] = useState<{
    detectedAxisId: number | null;
    detectedAxisName: string | null;
    confidence: number;
    matchedKeywords: string[];
    suggestions: Array<Repertoire & { matchScore?: number }>;
  } | null>(null);

  const todayIso = computeStudyDay(Date.now(), Number(settings.rolloverHour ?? 5));

  const loadData = useCallback(async () => {
    try {
      const [axList, repList, bookList, st] = await Promise.all([
        api.get<Axis[]>('/axes'),
        api.get<Repertoire[]>('/repertoires'),
        api.get<Book[]>('/books'),
        api.get<EssaysByAxisStats>('/stats/essays-by-axis'),
      ]);
      setAxes(axList);
      setRepertoires(repList);
      setBooks(bookList);
      setAxisStats(st);
      if (axList.length > 0 && selectedAxisId === 0) {
        setSelectedAxisId(axList[0].id);
      }
    } catch {
      // ignore
    }
  }, [selectedAxisId]);

  useEffect(() => {
    loadData();
  }, [loadData, dataVersion]);

  useEffect(() => {
    const qs = route.split('?')[1] || '';
    const params = new URLSearchParams(qs);
    const aId = Number(params.get('axisId'));
    if (aId > 0) setSelectedAxisId(aId);
  }, [route]);

  const openNewRepModal = useCallback(() => {
    setEditingRep(null);
    setRTitle('');
    setRAuthor('');
    setRCategory('filosofo');
    setRAxisId(selectedAxisId || axes[0]?.id || 0);
    setRBookId('');
    setRSummary('');
    setRHowToApply('');
    setRTags('');
    setRepModalOpen(true);
  }, [selectedAxisId, axes]);

  useEffect(() => {
    const onNewRep = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      openNewRepModal();
      if (prefill?.title) setRTitle(prefill.title);
    };
    const onNewAxis = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      setEditingAxis(null);
      setAxName(prefill?.title || '');
      setAxColor('#2563EB');
      setAxDesc('');
      setAxKeywords('');
      setAxisModalOpen(true);
    };
    window.addEventListener('enemhub:new-repertoire', onNewRep);
    window.addEventListener('enemhub:new-axis', onNewAxis);
    return () => {
      window.removeEventListener('enemhub:new-repertoire', onNewRep);
      window.removeEventListener('enemhub:new-axis', onNewAxis);
    };
  }, [openNewRepModal]);

  const openEditRepModal = (r: Repertoire) => {
    setEditingRep(r);
    setRTitle(r.title);
    setRAuthor(r.author_source || '');
    setRCategory(r.category);
    setRAxisId(r.axis_id);
    setRBookId(r.book_id ? String(r.book_id) : '');
    setRSummary(r.summary);
    setRHowToApply(r.how_to_apply || '');
    setRTags(r.tags.join(', '));
    setRepModalOpen(true);
  };

  const handleSaveAxis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!axName.trim()) return;
    const payload = {
      name: axName.trim(),
      color: axColor,
      description: axDesc.trim() || null,
      keywords: axKeywords.split(',').map((k) => k.trim()).filter(Boolean),
    };
    if (editingAxis) {
      await api.patch(`/axes/${editingAxis.id}`, payload);
      pushToast({ message: 'Eixo temático atualizado!', tone: 'success' });
    } else {
      const created = await api.post<Axis>('/axes', payload);
      setSelectedAxisId(created.id);
      pushToast({ message: 'Eixo temático criado!', tone: 'success' });
    }
    setAxisModalOpen(false);
    bumpData();
  };

  const handleSaveRepertoire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rTitle.trim() || !rSummary.trim()) return;
    const payload = {
      title: rTitle.trim(),
      author_source: rAuthor.trim() || null,
      category: rCategory,
      axis_id: rAxisId || null,
      book_id: rBookId ? Number(rBookId) : null,
      summary: rSummary.trim(),
      how_to_apply: rHowToApply.trim() || null,
      tags: rTags.split(',').map((t) => t.trim()).filter(Boolean),
    };
    if (editingRep) {
      await api.patch(`/repertoires/${editingRep.id}`, payload);
      pushToast({ message: 'Repertório atualizado!', tone: 'success' });
    } else {
      await api.post('/repertoires', payload);
      pushToast({ message: 'Repertório cadastrado!', tone: 'success' });
    }
    setRepModalOpen(false);
    bumpData();
  };

  const handleAddTopic = async () => {
    if (!selectedAxisId || newTopicTitle.trim().length < 3) return;
    await api.post('/axis-topics', {
      axis_id: selectedAxisId,
      title: newTopicTitle.trim(),
      board_hint: newTopicHint,
    });
    setNewTopicTitle('');
    bumpData();
  };

  const activeAxis = useMemo(
    () => axes.find((a) => a.id === selectedAxisId) ?? axes[0] ?? null,
    [axes, selectedAxisId]
  );

  const filteredRepertoires = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return repertoires.filter((r) => {
      if (selectedAxisId && r.axis_id !== selectedAxisId) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (q) {
        const hay = `${r.title} ${r.author_source || ''} ${r.summary} ${r.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [repertoires, selectedAxisId, categoryFilter, searchQ]);

  const dueSrsCards = useMemo(() => {
    return repertoires.filter((r) => {
      if (srsIncludeAll) return true;
      return !r.next_review_date || r.next_review_date <= todayIso;
    });
  }, [repertoires, srsIncludeAll, todayIso]);

  const currentSrsCard = dueSrsCards[0] ?? null;

  const handleSrsGrade = async (quality: 'hard' | 'good' | 'easy') => {
    if (!currentSrsCard) return;
    const updated = await api.post<Repertoire>(`/repertoires/${currentSrsCard.id}/review`, { quality });
    setSrsRevealed(false);
    pushToast({
      message: `Próxima revisão em ${updated.review_interval_days} dia(s) (${formatDateBR(updated.next_review_date || todayIso)}).`,
      tone: 'success',
    });
    bumpData();
  };

  const handleRunSuggestor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suggestTheme.trim()) return;
    const res = await api.post<typeof suggestResult>('/repertoires/suggest', {
      theme: suggestTheme.trim(),
      tags: suggestTags.split(',').map((t) => t.trim()).filter(Boolean),
      limit: 8,
    });
    setSuggestResult(res);
  };

  const copyRepertoireText = (r: Repertoire) => {
    const txt = `${r.title}${r.author_source ? ` (${r.author_source})` : ''}: ${r.summary}`;
    navigator.clipboard?.writeText(txt).then(() => {
      pushToast({ message: 'Citação copiada!', tone: 'success' });
    }).catch(() => {});
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight">Eixos Temáticos & Repertórios</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {axes.length} eixos · {repertoires.length} repertórios socioculturais · {repertoires.filter((r) => !r.next_review_date || r.next_review_date <= todayIso).length} revisões SRS hoje
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingAxis(null);
              setAxName('');
              setAxColor('#2563EB');
              setAxDesc('');
              setAxKeywords('');
              setAxisModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-full liquid-glass text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" /> Novo eixo
          </button>
          <button
            type="button"
            onClick={openNewRepModal}
            className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Novo repertório
          </button>
        </div>
      </div>

      <SegmentedPills
        groupId="repertoires-tabs"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'axes', label: 'Por Eixo' },
          { value: 'srs', label: `Modo Treino (${repertoires.filter((r) => !r.next_review_date || r.next_review_date <= todayIso).length})` },
          { value: 'suggest', label: 'Sugeridor de Tema' },
          { value: 'usage', label: 'Uso em Redações' },
        ]}
      />

      {/* ==================== TAB: POR EIXO ==================== */}
      {tab === 'axes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Axes Sidebar */}
          <div className="lg:col-span-4 space-y-2">
            {axes.map((ax) => {
              const active = activeAxis?.id === ax.id;
              return (
                <button
                  key={ax.id}
                  type="button"
                  onClick={() => setSelectedAxisId(ax.id)}
                  className={`w-full text-left p-3.5 rounded-2xl transition-all flex items-center justify-between gap-2 ${
                    active ? 'liquid-glass border border-[var(--accent)]/60 shadow-sm' : 'liquid-glass opacity-80 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: ax.color }} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{ax.name}</div>
                      <div className="text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                        {ax.repertoire_count ?? 0} repertórios · {ax.essay_count ?? 0} redações
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Axis Repertoires + Subtopics */}
          <div className="lg:col-span-8 space-y-4">
            {activeAxis && (
              <div className="rounded-[22px] liquid-glass p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: activeAxis.color }} />
                      <h2 className="text-lg font-display font-bold">{activeAxis.name}</h2>
                    </div>
                    {activeAxis.description && (
                      <p className="text-xs text-[var(--text-secondary)] mt-1">{activeAxis.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAxis(activeAxis);
                        setAxName(activeAxis.name);
                        setAxColor(activeAxis.color);
                        setAxDesc(activeAxis.description || '');
                        setAxKeywords((activeAxis.keywords || []).join(', '));
                        setAxisModalOpen(true);
                      }}
                      className="p-2 rounded-full bg-[var(--surface-2)] text-xs"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {!activeAxis.is_system && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.del(`/axes/${activeAxis.id}`);
                          setSelectedAxisId(0);
                          bumpData();
                        }}
                        className="p-2 rounded-full bg-[var(--surface-2)] hover:text-[var(--semantic-error)] text-xs"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Subtemas / Recortes */}
                <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                    Subtemas e Recortes Prováveis
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(activeAxis.topics ?? []).map((t) => (
                      <div key={t.id} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs">
                        <span>{t.title}</span>
                        {t.board_hint && <span className="text-[10px] font-semibold text-[var(--accent)]">· {t.board_hint}</span>}
                        <button
                          type="button"
                          onClick={async () => {
                            await api.del(`/axis-topics/${t.id}`);
                            bumpData();
                          }}
                          className="text-[var(--text-tertiary)] hover:text-[var(--semantic-error)]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      type="text"
                      value={newTopicTitle}
                      onChange={(e) => setNewTopicTitle(e.target.value)}
                      placeholder="Adicionar novo recorte temático..."
                      className="flex-1 min-w-[200px] rounded-xl bg-[var(--surface-2)] px-3 py-1.5 text-xs outline-none"
                    />
                    <LiquidSelect
                      ariaLabel="Banca sugerida"
                      value={newTopicHint}
                      onChange={setNewTopicHint}
                      options={[
                        { value: 'ENEM', label: 'ENEM' },
                        { value: 'UFG', label: 'UFG' },
                        { value: 'UniRV', label: 'UniRV' },
                      ]}
                      className="w-28"
                    />
                    <button
                      type="button"
                      onClick={handleAddTopic}
                      className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
                    >
                      + Recorte
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Filter & Repertoire Cards */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Filtrar repertórios..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl liquid-glass text-xs outline-none"
                />
              </div>
              <LiquidSelect
                ariaLabel="Filtrar categoria"
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[
                  { value: 'all', label: 'Todas categorias' },
                  ...Object.entries(REPERTOIRE_CATEGORY_LABELS).map(([k, v]) => ({ value: k, label: v })),
                ]}
                className="w-48"
              />
            </div>

            {filteredRepertoires.length === 0 ? (
              <div className="rounded-[22px] liquid-glass p-8 text-center space-y-2">
                <Quote className="w-7 h-7 mx-auto text-[var(--text-tertiary)]" />
                <p className="text-sm font-medium">Nenhum repertório cadastrado neste eixo.</p>
                <button
                  type="button"
                  onClick={openNewRepModal}
                  className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                >
                  + Cadastrar repertório aqui
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRepertoires.map((r) => (
                  <div key={r.id} className="rounded-[22px] liquid-glass p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-display font-bold">{r.title}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {[REPERTOIRE_CATEGORY_LABELS[r.category], r.author_source, r.book_title ? `Livro: ${r.book_title}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => copyRepertoireText(r)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]" title="Copiar citação">
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => openEditRepModal(r)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.del(`/repertoires/${r.id}`);
                            bumpData();
                          }}
                          className="p-1.5 rounded-full hover:text-[var(--semantic-error)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-sm leading-relaxed">{r.summary}</p>
                    {r.how_to_apply && (
                      <div className="text-xs text-[var(--text-secondary)] bg-[var(--surface-2)]/65 rounded-xl p-2.5">
                        <strong>Como aplicar:</strong> {r.how_to_apply}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)] pt-1">
                      <span>
                        Usado em {r.usage_count ?? 0} redação(ões) · SRS: {r.review_interval_days}d (próx. {r.next_review_date ? formatDateBR(r.next_review_date) : 'hoje'})
                      </span>
                      {r.tags.length > 0 && <span>{r.tags.join(' · ')}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB: MODO TREINO SRS ==================== */}
      {tab === 'srs' && (
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">
              Fila de memorização ativa ({dueSrsCards.length} cards disponíveis)
            </span>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={srsIncludeAll} onChange={(e) => setSrsIncludeAll(e.target.checked)} />
              Incluir todos (prática livre)
            </label>
          </div>

          {!currentSrsCard ? (
            <div className="rounded-[24px] liquid-glass p-10 text-center space-y-2">
              <Check className="w-8 h-8 mx-auto text-[var(--semantic-success)]" />
              <h3 className="text-base font-display font-bold">Revisões SRS de repertórios concluídas!</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Todos os seus cards estão em dia. Marque "Incluir todos" acima se quiser treinar mais.
              </p>
            </div>
          ) : (
            <div className="rounded-[26px] liquid-glass p-6 sm:p-8 space-y-5 text-center">
              <div className="text-xs font-semibold text-[var(--accent)]">
                {currentSrsCard.axis_name || 'Repertório'} · {REPERTOIRE_CATEGORY_LABELS[currentSrsCard.category]}
              </div>
              <h3 className="text-2xl font-display font-bold">{currentSrsCard.title}</h3>
              {currentSrsCard.author_source && (
                <p className="text-sm text-[var(--text-secondary)]">{currentSrsCard.author_source}</p>
              )}

              {!srsRevealed ? (
                <div className="pt-4">
                  <button
                    type="button"
                    onClick={() => setSrsRevealed(true)}
                    className="px-6 py-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Brain className="w-4 h-4" /> Mostrar tese e argumentação
                  </button>
                </div>
              ) : (
                <div className="space-y-4 pt-3 border-t border-[var(--border-hairline)] text-left">
                  <p className="text-sm leading-relaxed">{currentSrsCard.summary}</p>
                  {currentSrsCard.how_to_apply && (
                    <div className="p-3 rounded-xl bg-[var(--surface-2)]/70 text-xs text-[var(--text-secondary)]">
                      <strong>Aplicação na redação:</strong> {currentSrsCard.how_to_apply}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => handleSrsGrade('hard')}
                      className="px-4 py-2 rounded-full bg-[var(--semantic-error)]/15 text-[var(--semantic-error)] text-xs font-semibold"
                    >
                      Difícil (1 dia)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSrsGrade('good')}
                      className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                    >
                      Lembrei bem
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSrsGrade('easy')}
                      className="px-4 py-2 rounded-full bg-[var(--semantic-success)]/15 text-[var(--semantic-success)] text-xs font-semibold"
                    >
                      Fácil (avançar +2)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB: SUGERIDOR DETERMINÍSTICO ==================== */}
      {tab === 'suggest' && (
        <div className="space-y-4">
          <form onSubmit={handleRunSuggestor} className="rounded-[22px] liquid-glass p-5 space-y-3">
            <h3 className="text-sm font-display font-bold">Sugeridor Determinístico por Tema de Redação</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Cole a frase-tema da prova (ENEM, UniRV ou UFG). O sistema identifica o eixo temático por palavras-chave e ranqueia seus repertórios.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                required
                value={suggestTheme}
                onChange={(e) => setSuggestTheme(e.target.value)}
                placeholder="Ex: Desafios para a valorização da herança africana no Brasil"
                className="flex-1 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm outline-none"
              />
              <input
                type="text"
                value={suggestTags}
                onChange={(e) => setSuggestTags(e.target.value)}
                placeholder="Tags extras (opcional)"
                className="sm:w-52 rounded-xl bg-[var(--surface-2)] px-3.5 py-2.5 text-xs outline-none"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" /> Sugerir
              </button>
            </div>
          </form>

          {suggestResult && (
            <div className="space-y-3">
              <div className="rounded-2xl liquid-glass p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  Eixo identificado: <strong>{suggestResult.detectedAxisName || 'Geral'}</strong>
                  {suggestResult.matchedKeywords.length > 0 && ` · Palavras-chave: ${suggestResult.matchedKeywords.join(', ')}`}
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/redacoes')}
                  className="text-[var(--accent)] font-semibold hover:underline inline-flex items-center gap-1"
                >
                  <FileText className="w-3.5 h-3.5" /> Ir para Redações
                </button>
              </div>

              {suggestResult.suggestions.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)] p-4">Nenhum repertório cadastrado ainda para este eixo.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {suggestResult.suggestions.map((s) => (
                    <div key={s.id} className="rounded-2xl liquid-glass p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold">{s.title}</div>
                          <div className="text-xs text-[var(--text-secondary)]">{s.axis_name} · {s.author_source || REPERTOIRE_CATEGORY_LABELS[s.category]}</div>
                        </div>
                        <button type="button" onClick={() => copyRepertoireText(s)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs leading-relaxed">{s.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB: USO EM REDAÇÕES ==================== */}
      {tab === 'usage' && axisStats && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-2xl liquid-glass p-4">
              <div className="text-xs text-[var(--text-tertiary)]">Média C2 (com repertório vinculado)</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">{axisStats.c2Impact.avgWithRepC2 ?? '—'}</div>
            </div>
            <div className="rounded-2xl liquid-glass p-4">
              <div className="text-xs text-[var(--text-tertiary)]">Média C2 (sem vínculo)</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">{axisStats.c2Impact.avgWithoutRepC2 ?? '—'}</div>
            </div>
            <div className="rounded-2xl liquid-glass p-4">
              <div className="text-xs text-[var(--text-tertiary)]">Redações sem eixo</div>
              <div className="text-2xl font-mono-tabular font-bold mt-1">{axisStats.unclassifiedCount}</div>
            </div>
          </div>

          <div className="rounded-[22px] liquid-glass p-5 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[var(--text-tertiary)] border-b border-[var(--border-hairline)]">
                  <th className="py-2 pr-3">Eixo Temático</th>
                  <th className="py-2 px-3">Repertórios</th>
                  <th className="py-2 px-3">Redações</th>
                  <th className="py-2 px-3">Média %</th>
                  <th className="py-2 px-3">Média C2</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {axisStats.byAxis.map((row) => (
                  <tr key={row.axis_id}>
                    <td className="py-2.5 pr-3 font-medium flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                      {row.name}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular">{row.repertoiresCount}</td>
                    <td className="py-2.5 px-3 font-mono-tabular">{row.essaysCount}</td>
                    <td className="py-2.5 px-3 font-mono-tabular">{row.avgNormalizedPct !== null ? `${row.avgNormalizedPct}%` : '—'}</td>
                    <td className="py-2.5 px-3 font-mono-tabular">{row.avgC2 ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== MODAL: NOVO / EDITAR EIXO ==================== */}
      <SpringModal
        open={axisModalOpen}
        onClose={() => setAxisModalOpen(false)}
        ariaLabel="Eixo temático"
        zIndexClass="z-[82]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6"
      >
        <form onSubmit={handleSaveAxis} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">{editingAxis ? 'Editar eixo temático' : 'Novo eixo temático'}</h3>
            <button type="button" onClick={() => setAxisModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Nome do eixo *</label>
            <input type="text" required value={axName} onChange={(e) => setAxName(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm" />
          </div>
          <ColorPicker label="Cor" value={axColor} onChange={setAxColor} presets={SUBJECT_COLOR_PALETTE.slice(0, 8)} />
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Descrição</label>
            <textarea rows={2} value={axDesc} onChange={(e) => setAxDesc(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] p-2.5 text-xs" />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Palavras-chave de auto-classificação (vírgula)</label>
            <input type="text" value={axKeywords} onChange={(e) => setAxKeywords(e.target.value)} placeholder="escola, ensino, evasao..." className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAxisModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">
              Cancelar
            </button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
              Salvar
            </button>
          </div>
        </form>
      </SpringModal>

      {/* ==================== MODAL: NOVO / EDITAR REPERTÓRIO ==================== */}
      <SpringModal
        open={repModalOpen}
        onClose={() => setRepModalOpen(false)}
        ariaLabel="Repertório sociocultural"
        zIndexClass="z-[82]"
        panelClassName="w-full max-w-lg rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveRepertoire} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold">{editingRep ? 'Editar repertório' : 'Novo repertório'}</h3>
            <button type="button" onClick={() => setRepModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Título / Conceito *</label>
            <input type="text" required value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder="Ex: Cidadania de Papel, Modernidade Líquida..." className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Autor / Fonte</label>
              <input type="text" value={rAuthor} onChange={(e) => setRAuthor(e.target.value)} placeholder="Gilberto Dimenstein, Bauman..." className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Categoria</label>
              <LiquidSelect
                ariaLabel="Categoria do repertório"
                value={rCategory}
                onChange={(v) => setRCategory(v as RepertoireCategory)}
                options={Object.entries(REPERTOIRE_CATEGORY_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Eixo temático</label>
              <LiquidSelect
                ariaLabel="Eixo do repertório"
                value={String(rAxisId)}
                onChange={(v) => setRAxisId(Number(v))}
                options={axes.map((a) => ({ value: String(a.id), label: a.name }))}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Vincular a livro (opcional)</label>
              <LiquidSelect
                ariaLabel="Livro vinculado"
                value={rBookId}
                onChange={setRBookId}
                options={[{ value: '', label: 'Nenhum' }, ...books.map((b) => ({ value: String(b.id), label: b.title }))]}
                className="w-full"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Tese / Citação *</label>
            <textarea required rows={3} value={rSummary} onChange={(e) => setRSummary(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] p-2.5 text-xs" />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Como articular na argumentação</label>
            <textarea rows={2} value={rHowToApply} onChange={(e) => setRHowToApply(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] p-2.5 text-xs" />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Tags (vírgula)</label>
            <input type="text" value={rTags} onChange={(e) => setRTags(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRepModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">
              Cancelar
            </button>
            <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
              Salvar
            </button>
          </div>
        </form>
      </SpringModal>
    </div>
  );
}
