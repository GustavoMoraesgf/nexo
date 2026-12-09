import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  UserPlus,
  Search,
  Upload,
  FileText,
  Trash2,
  Copy,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowUp,
  ArrowDown,
  Edit3,
  MessageSquare,
  Sparkles,
  Link2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
} from 'recharts';
import { api } from '../lib/api';
import { ApiFileAnchor, ApiFileIframe, ApiFileImage } from '../lib/localFiles';
import { ColorPicker } from '../components/ColorPicker';
import { BoardBadge, BoardRubricDetail } from '../components/BoardEssayRubricFields';
import { StandardEssayModal } from '../components/StandardEssayModal';
import { SegmentedPills, SpringModal } from '../components/MotionPrimitives';
import { IOS_ROUTE_EASE } from '../components/motionConfig';
import { LiquidSelect } from '../components/LiquidSelect';
import { useAppStore } from '../stores/useAppStore';
import {
  COMPETENCIES,
  EXAM_BOARD_META,
  FUVEST_ESSAY_CRITERIA_META,
  SUBJECT_COLOR_PALETTE,
  computeFuvestEssayScore,
  computeStudyDay,
  computeUfgEssayScore,
  computeUniRvEssayScore,
  formatDateBR,
  formatEssayScore,
  getEssayNormalizedPercent,
  getEssayScoreBand,
} from '../shared/rules';
import type { Axis, Essay, EssayGrader, ExamBoard, Repertoire } from '../shared/types';

type EssayTab = 'lista' | 'evolucao' | 'corretores';

export function EssaysPage() {
  const { route, navigate, pushToast, dataVersion, bumpData, playSound } = useAppStore();
  const todayIso = computeStudyDay(Date.now(), 5);

  const [tab, setTab] = useState<EssayTab>('lista');
  const [essays, setEssays] = useState<Essay[]>([]);
  const [graders, setGraders] = useState<EssayGrader[]>([]);
  const [axes, setAxes] = useState<Axis[]>([]);
  const [repertoires, setRepertoires] = useState<Repertoire[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [filterGraderId, setFilterGraderId] = useState<number | ''>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterBoard, setFilterBoard] = useState<'' | ExamBoard>('');
  const [filterAxisId, setFilterAxisId] = useState<number | ''>('');
  const [evolBoardFilter, setEvolBoardFilter] = useState<'ALL' | ExamBoard>('ALL');

  // Essay Form Modal (standardized)
  const [essayModalOpen, setEssayModalOpen] = useState(false);
  const [editingEssay, setEditingEssay] = useState<Essay | null>(null);
  const [modalDefaultBoard, setModalDefaultBoard] = useState<ExamBoard>('ENEM');
  const [modalDefaultOrigin, setModalDefaultOrigin] = useState<Essay['origin']>('free');
  const [modalSelectedGraderId, setModalSelectedGraderId] = useState<number | null>(null);
  const [modalInitialTheme, setModalInitialTheme] = useState('');

  // Grader Modal (works both from top bar AND inline from inside essay modal!)
  const [graderModalOpen, setGraderModalOpen] = useState(false);
  const [editingGrader, setEditingGrader] = useState<EssayGrader | null>(null);
  const [graderName, setGraderName] = useState('');
  const [graderType, setGraderType] = useState<EssayGrader['type']>('professor');
  const [graderColor, setGraderColor] = useState('#FF7A1F');
  const [graderNotes, setGraderNotes] = useState('');
  const [graderErr, setGraderErr] = useState('');

  // Detail Viewer Modal
  const [detailEssay, setDetailEssay] = useState<(Essay & { previous?: Essay | null }) | null>(null);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);

  const loadData = () => {
    Promise.all([
      api.get<Essay[]>('/essays'),
      api.get<EssayGrader[]>('/graders'),
      api.get<Axis[]>('/axes'),
      api.get<Repertoire[]>('/repertoires'),
    ])
      .then(([es, gr, ax, reps]) => {
        setEssays(es);
        setGraders(gr);
        setAxes(ax);
        setRepertoires(reps);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, [dataVersion]);

  useEffect(() => {
    const onNewEssay = (ev: Event) => {
      const prefill = (
        ev as CustomEvent<{ prefill?: { title?: string; board?: ExamBoard; origin?: Essay['origin'] } }>
      ).detail?.prefill;
      openNewEssay(prefill?.origin ?? 'free', prefill?.title || '', prefill?.board ?? 'ENEM');
    };
    const onNewGrader = (ev: Event) => {
      const prefill = (ev as CustomEvent<{ prefill?: { title?: string } }>).detail?.prefill;
      openNewGrader(null, prefill?.title || '');
    };
    window.addEventListener('enemhub:new-essay', onNewEssay);
    window.addEventListener('enemhub:new-grader', onNewGrader);
    return () => {
      window.removeEventListener('enemhub:new-essay', onNewEssay);
      window.removeEventListener('enemhub:new-grader', onNewGrader);
    };
  }, [graders]);

  useEffect(() => {
    const openId = new URLSearchParams(route.split('?')[1] || '').get('open');
    if (openId) {
      openDetail(Number(openId));
    }
  }, [route]);

  const openNewEssay = (preOrigin: Essay['origin'] = 'free', preTheme = '', preBoard: ExamBoard = 'ENEM') => {
    setEditingEssay(null);
    setModalDefaultOrigin(preOrigin);
    setModalDefaultBoard(preBoard);
    setModalInitialTheme(preTheme);
    setModalSelectedGraderId(graders[0]?.id ?? null);
    setEssayModalOpen(true);
  };

  const openEditEssay = (e: Essay) => {
    setEditingEssay(e);
    setModalDefaultOrigin(e.origin);
    setModalDefaultBoard(e.exam_board ?? 'ENEM');
    setModalInitialTheme('');
    setModalSelectedGraderId(e.grader_id ?? null);
    setEssayModalOpen(true);
  };

  const openNewGrader = (editing: EssayGrader | null = null, prefillName = '') => {
    setEditingGrader(editing);
    setGraderName(editing?.name ?? prefillName);
    setGraderType(editing?.type ?? 'professor');
    setGraderColor(editing?.color ?? SUBJECT_COLOR_PALETTE[Math.floor(Math.random() * 12)]);
    setGraderNotes(editing?.notes ?? '');
    setGraderErr('');
    setGraderModalOpen(true);
  };

  const openDetail = async (id: number) => {
    try {
      const full = await api.get<Essay & { previous?: Essay | null }>(`/essays/${id}`);
      setDetailEssay(full);
      setActiveFileIdx(0);
      setImgZoom(1);
      setImgRotate(0);
    } catch {
      // ignore
    }
  };

  const handleSaveGrader = async (e: React.FormEvent) => {
    e.preventDefault();
    setGraderErr('');
    if (!graderName.trim()) {
      setGraderErr('Informe o nome do corretor');
      return;
    }
    try {
      if (editingGrader) {
        const updated = await api.patch<EssayGrader>(`/graders/${editingGrader.id}`, {
          name: graderName.trim(),
          type: graderType,
          color: graderColor,
          notes: graderNotes || null,
        });
        setGraders((prev) => prev.map((g) => (g.id === updated.id ? { ...g, ...updated } : g)));
        pushToast({ message: 'Corretor atualizado!', tone: 'success' });
      } else {
        const created = await api.post<EssayGrader>('/graders', {
          name: graderName.trim(),
          type: graderType,
          color: graderColor,
          notes: graderNotes || null,
        });
        // Optimistic immediate insertion into radio group!
        setGraders((prev) => [created, ...prev]);
        if (essayModalOpen) {
          setModalSelectedGraderId(created.id);
          pushToast({ message: `Corretor "${created.name}" selecionado!`, tone: 'success' });
        } else {
          pushToast({
            message: 'Corretor adicionado. Usar em uma nova redação?',
            tone: 'success',
            actionLabel: 'Nova redação',
            onAction: () => {
              openNewEssay();
              setModalSelectedGraderId(created.id);
            },
          });
        }
      }
      setGraderModalOpen(false);
      playSound('save_item');
      bumpData();
    } catch (err) {
      setGraderErr((err as Error).message);
    }
  };

  const handleBatchAutoClassify = async () => {
    try {
      const res = await api.post<{ updated: number }>('/essays/auto-classify', { onlyMissing: true });
      bumpData();
      pushToast({
        message:
          res.updated > 0
            ? `${res.updated} redação(ões) classificada(s) por eixo temático!`
            : 'Todas as redações possíveis já estão classificadas.',
        tone: res.updated > 0 ? 'success' : 'info',
      });
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    }
  };

  const handleDeleteEssay = async (eItem: Essay) => {
    await api.del(`/essays/${eItem.id}`);
    if (detailEssay?.id === eItem.id) setDetailEssay(null);
    pushToast({
      message: `Redação "${eItem.theme}" movida para a lixeira.`,
      undoAction: async () => {
        await api.post(`/trash/essays/${eItem.id}/restore`);
        bumpData();
      },
    });
    bumpData();
  };

  const filteredEssays = useMemo(() => {
    return essays.filter((e) => {
      if (searchQ && !e.theme.toLowerCase().includes(searchQ.toLowerCase())) return false;
      if (filterGraderId && e.grader_id !== filterGraderId) return false;
      if (filterStatus && e.status !== filterStatus) return false;
      if (filterBoard && (e.exam_board ?? 'ENEM') !== filterBoard) return false;
      if (filterAxisId && e.axis_id !== filterAxisId) return false;
      return true;
    });
  }, [essays, searchQ, filterGraderId, filterStatus, filterBoard, filterAxisId]);

  const usedThemes = useMemo(() => Array.from(new Set(essays.map((e) => e.theme))), [essays]);

  const bandClass = (score: number | null | undefined, b: ExamBoard = 'ENEM') => {
    const band = getEssayScoreBand(score, b);
    if (band === 'success') return 'text-[var(--semantic-success)]';
    if (band === 'info') return 'text-[var(--semantic-info)]';
    if (band === 'warning') return 'text-[var(--semantic-warning)]';
    if (band === 'error') return 'text-[var(--semantic-error)]';
    return 'text-[var(--text-secondary)]';
  };

  const evolutionEssays = useMemo(() => {
    return [...essays]
      .filter((e) => {
        if (e.status !== 'graded' && e.status !== 'zero') return false;
        if (evolBoardFilter !== 'ALL' && (e.exam_board ?? 'ENEM') !== evolBoardFilter) return false;
        return true;
      })
      .reverse()
      .map((e) => ({
        ...e,
        normalizedPct: getEssayNormalizedPercent(e.total, e.max_score, e.exam_board ?? 'ENEM') ?? 0,
      }));
  }, [essays, evolBoardFilter]);

  const compAverages = useMemo(() => {
    const enemOnly = evolutionEssays.filter((e) => (e.exam_board ?? 'ENEM') === 'ENEM');
    if (enemOnly.length === 0) return [];
    return COMPETENCIES.map((c) => {
      const avg = enemOnly.reduce((a, b) => a + Number(b[c.key] ?? 0), 0) / enemOnly.length;
      return { comp: c.code, media: Math.round(avg) };
    });
  }, [evolutionEssays]);

  const fuvestCriterionAverages = useMemo(() => {
    const fuvestOnly = evolutionEssays.filter(
      (e) => (e.exam_board ?? 'ENEM') === 'FUVEST' && e.rubric_data?.board === 'FUVEST'
    );
    if (fuvestOnly.length === 0) return { items: [], weakestKey: null as string | null };
    const rows = FUVEST_ESSAY_CRITERIA_META.map((cm) => {
      let sumWeightedPct = 0;
      let sumWeighted = 0;
      let sumLevel = 0;
      for (const e of fuvestOnly) {
        const res = computeFuvestEssayScore(e.rubric_data as Parameters<typeof computeFuvestEssayScore>[0], e.status);
        const maxLvl = res.rubricVersion === 'simulado_2025' ? 3 : 4;
        const item = res.perCriterion[cm.key];
        sumLevel += item.level;
        sumWeighted += item.weighted;
        sumWeightedPct += (item.weighted / (cm.weight * maxLvl)) * 100;
      }
      const n = fuvestOnly.length;
      const avgWeighted = Number((sumWeighted / n).toFixed(2));
      const avgLevel = Number((sumLevel / n).toFixed(2));
      const avgPct = Math.round(sumWeightedPct / n);
      return {
        key: cm.key,
        code: `${cm.code} (P${cm.weight})`,
        short: cm.short,
        weight: cm.weight,
        mediaPonderada: avgWeighted,
        mediaNivel: avgLevel,
        pct: avgPct,
        perdaPonderada: Number((cm.weight * 4 - avgWeighted).toFixed(2)),
      };
    });
    // Critério mais fraco ponderado pelo peso: menor aproveitamento ponderal (ou maior perda ponderada)
    const weakest = rows.reduce((min, cur) =>
      cur.pct < min.pct || (cur.pct === min.pct && cur.weight > min.weight) ? cur : min
    );
    return { items: rows, weakestKey: weakest.key };
  }, [evolutionEssays]);

  return (
    <div className="space-y-5">
      {/* Top Bar: Title + [+ Adicionar redação] and [+ Adicionar corretor] side-by-side outside any form */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold">Redações</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            ENEM (C1–C5 · 1000), UniRV (ANEXO III · 8,0), UFG (24,0 pts) e FUVEST (4 critérios · /50 estimativa)
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openNewEssay()}
            className="flex-1 sm:flex-initial px-4 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Adicionar redação
          </button>
          <button
            type="button"
            onClick={() => openNewGrader()}
            className="flex-1 sm:flex-initial px-4 py-2.5 rounded-full border border-[var(--border-hairline)] bg-[var(--surface-1)] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[var(--surface-2)] whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" /> Adicionar corretor
          </button>
        </div>
      </div>

      {/* Tabs: Lista · Evolução · Corretores */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
          <SegmentedPills
            groupId="essays-main-tabs"
            value={tab}
            onChange={(t) => setTab(t)}
            buttonClassName="px-4 py-1.5"
            options={[
              { value: 'lista', label: `Lista (${essays.length})` },
              { value: 'evolucao', label: 'Evolução' },
              { value: 'corretores', label: `Corretores (${graders.length})` },
            ]}
          />
        </div>

        {tab === 'lista' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar tema..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs w-44"
              />
            </div>
            <LiquidSelect
              ariaLabel="Filtrar por banca"
              value={filterBoard}
              onChange={(v) => setFilterBoard(v as '' | ExamBoard)}
              options={[
                { value: '', label: 'Todas bancas' },
                { value: 'ENEM', label: 'ENEM', dotColor: EXAM_BOARD_META.ENEM.color },
                { value: 'UNIRV', label: 'UniRV', dotColor: EXAM_BOARD_META.UNIRV.color },
                { value: 'UFG', label: 'UFG', dotColor: EXAM_BOARD_META.UFG.color },
                { value: 'FUVEST', label: 'FUVEST', dotColor: EXAM_BOARD_META.FUVEST.color },
              ]}
              className="rounded-full bg-[var(--surface-1)] px-3 py-1.5 text-xs"
            />
            <LiquidSelect
              ariaLabel="Filtrar por corretor"
              value={filterGraderId}
              onChange={(v) => setFilterGraderId(v ? Number(v) : '')}
              options={[
                { value: '', label: 'Todos corretores' },
                ...graders.map((g) => ({ value: g.id, label: g.name, dotColor: g.color })),
              ]}
              className="rounded-full bg-[var(--surface-1)] px-3 py-1.5 text-xs"
            />
            <LiquidSelect
              ariaLabel="Filtrar por eixo temático"
              value={filterAxisId}
              onChange={(v) => setFilterAxisId(v ? Number(v) : '')}
              options={[
                { value: '', label: 'Todos eixos' },
                ...axes.map((a) => ({ value: a.id, label: a.name, dotColor: a.color })),
              ]}
              className="rounded-full bg-[var(--surface-1)] px-3 py-1.5 text-xs"
            />
            <LiquidSelect
              ariaLabel="Filtrar por status"
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: '', label: 'Todos status' },
                { value: 'graded', label: 'Corrigida' },
                { value: 'waiting', label: 'Aguardando' },
                { value: 'draft', label: 'Rascunho' },
                { value: 'zero', label: 'Zerada' },
              ]}
              className="rounded-full bg-[var(--surface-1)] px-3 py-1.5 text-xs"
            />
            {essays.some((e) => !e.axis_id) && (
              <button
                type="button"
                onClick={handleBatchAutoClassify}
                className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto-classificar eixos
              </button>
            )}
          </div>
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.16, ease: IOS_ROUTE_EASE }}
        >
          {/* TAB 1: LISTA DE REDAÇÕES */}
          {tab === 'lista' && (
            filteredEssays.length === 0 ? (
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-12 text-center space-y-3">
                <FileText className="w-10 h-10 mx-auto text-[var(--text-tertiary)]" />
                <p className="text-sm text-[var(--text-secondary)]">Nenhuma redação encontrada ainda.</p>
                <button type="button" onClick={() => openNewEssay()} className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">
                  Adicionar primeira redação
                </button>
              </div>
            ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredEssays.map((e) => {
              const firstImg = e.files?.find((f) => f.mime.startsWith('image/'));
              const eBoard: ExamBoard = e.exam_board ?? 'ENEM';
              const unirvCalc = eBoard === 'UNIRV' && e.rubric_data?.board === 'UNIRV'
                ? computeUniRvEssayScore(e.rubric_data, e.line_count, e.status)
                : null;
              const ufgCalc = eBoard === 'UFG' && e.rubric_data?.board === 'UFG'
                ? computeUfgEssayScore(e.rubric_data, e.status)
                : null;
              const fuvestCalc = eBoard === 'FUVEST' && e.rubric_data?.board === 'FUVEST'
                ? computeFuvestEssayScore(e.rubric_data, e.status)
                : null;
              return (
                <div
                  key={e.id}
                  className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 flex flex-col justify-between gap-4 hover:border-[var(--text-tertiary)] transition-colors"
                >
                  <button type="button" onClick={() => openDetail(e.id)} className="text-left space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] text-[var(--text-tertiary)] flex flex-wrap items-center gap-1.5">
                          <BoardBadge board={eBoard} />
                          <span>{formatDateBR(e.done_date)}</span>
                          {e.grader_name && (
                            <>
                              <span>·</span>
                              <span className="truncate">{e.grader_name}</span>
                            </>
                          )}
                          {e.axis_name && (
                            <>
                              <span>·</span>
                              <span className="truncate text-[var(--accent)] font-medium">{e.axis_name}</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold mt-1 line-clamp-2">{e.theme}</h3>
                        {e.essay_title && (
                          <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">“{e.essay_title}”</p>
                        )}
                      </div>

                      <div className={`text-xl font-mono-tabular font-bold shrink-0 text-right ${bandClass(e.total, eBoard)}`}>
                        {formatEssayScore(e.total, e.max_score, eBoard)}
                      </div>
                    </div>

                    {firstImg && (
                      <div className="h-28 rounded-xl overflow-hidden bg-[var(--surface-2)] border border-[var(--border-hairline)]">
                        <ApiFileImage apiPath={`/api/files/essay/${firstImg.id}`} alt={e.theme} className="w-full h-full object-cover" />
                      </div>
                    )}

                    {/* Mini breakdown por banca */}
                    {eBoard === 'ENEM' ? (
                      <div className="grid grid-cols-5 gap-1.5 pt-1">
                        {COMPETENCIES.map((c) => {
                          const val = Number(e[c.key] ?? 0);
                          return (
                            <div key={c.key} className="space-y-1">
                              <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                                <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${(val / 200) * 100}%` }} />
                              </div>
                              <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)] text-center">
                                {c.code} {e[c.key] ?? '—'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : eBoard === 'UNIRV' && unirvCalc ? (
                      <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px] font-mono-tabular text-center">
                        <div className="rounded-lg bg-[var(--surface-2)] py-1 px-1.5">
                          <span className="text-[var(--text-tertiary)]">I: </span>
                          <strong>{unirvCalc.subI.toFixed(1)}</strong>/1
                        </div>
                        <div className="rounded-lg bg-[var(--surface-2)] py-1 px-1.5">
                          <span className="text-[var(--text-tertiary)]">II: </span>
                          <strong>{unirvCalc.subII.toFixed(1)}</strong>/3
                        </div>
                        <div className="rounded-lg bg-[var(--surface-2)] py-1 px-1.5">
                          <span className="text-[var(--text-tertiary)]">III: </span>
                          <strong>{unirvCalc.subIII.toFixed(1)}</strong>/4
                        </div>
                      </div>
                    ) : eBoard === 'UFG' && ufgCalc ? (
                      <div className="grid grid-cols-4 gap-1 pt-1 text-[10px] font-mono-tabular text-center">
                        <div className="rounded-lg bg-[var(--surface-2)] py-1">T {ufgCalc.avgCriteria.tema}</div>
                        <div className="rounded-lg bg-[var(--surface-2)] py-1">G {ufgCalc.avgCriteria.genero}</div>
                        <div className="rounded-lg bg-[var(--surface-2)] py-1">M {ufgCalc.avgCriteria.modalidade}</div>
                        <div className="rounded-lg bg-[var(--surface-2)] py-1">C {ufgCalc.avgCriteria.coesao_coerencia}</div>
                      </div>
                    ) : eBoard === 'FUVEST' && fuvestCalc ? (
                      <div className="space-y-1 pt-1">
                        <div className="grid grid-cols-4 gap-1 text-[10px] font-mono-tabular text-center">
                          <div className="rounded-lg bg-[var(--surface-2)] py-1">Q1 {fuvestCalc.perCriterion.tema_coletanea_autoria.level}</div>
                          <div className="rounded-lg bg-[var(--surface-2)] py-1">Q2 {fuvestCalc.perCriterion.tipo_genero.level}</div>
                          <div className="rounded-lg bg-[var(--surface-2)] py-1">Q3 {fuvestCalc.perCriterion.coesao_coerencia.level}</div>
                          <div className="rounded-lg bg-[var(--surface-2)] py-1">Q4 {fuvestCalc.perCriterion.norma_vocabulario.level}</div>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)]">
                          <span>Proposta {e.rubric_data?.board === 'FUVEST' ? e.rubric_data.proposta : 1}</span>
                          <span>{fuvestCalc.isEliminated ? 'Zerada — elimina' : 'estimativa'}</span>
                        </div>
                      </div>
                    ) : null}
                  </button>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-xs">
                    <span className="text-[var(--text-tertiary)]">
                      {e.exam_name ? `Origem: ${e.exam_name}` : e.line_count ? `${e.line_count} linhas · ${e.files?.length ?? 0} anexo(s)` : `${e.files?.length ?? 0} anexo(s)`}
                    </span>
                    <div className="flex items-center gap-1">
                      <button type="button" aria-label={`Editar ${e.theme}`} onClick={() => openEditEssay(e)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicar ${e.theme}`}
                        onClick={async () => {
                          await api.post(`/essays/${e.id}/duplicate`);
                          bumpData();
                        }}
                        className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" aria-label={`Excluir ${e.theme}`} onClick={() => handleDeleteEssay(e)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)] hover:text-[var(--semantic-error)]">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB 2: EVOLUÇÃO */}
      {tab === 'evolucao' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs text-[var(--text-secondary)]">Filtrar evolução por banca:</span>
            <div className="p-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs">
              <SegmentedPills
                groupId="essays-evol-board"
                value={evolBoardFilter}
                onChange={(v) => setEvolBoardFilter(v)}
                buttonClassName="px-3 py-1"
                options={[
                  { value: 'ALL', label: 'Todas (% normalizado)' },
                  { value: 'ENEM', label: 'ENEM (0–1000)' },
                  { value: 'UNIRV', label: 'UniRV (0–8,0)' },
                  { value: 'UFG', label: 'UFG (0–24)' },
                  { value: 'FUVEST', label: 'FUVEST (0–50 estimativa)' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
              <h3 className="text-base font-semibold">
                {evolBoardFilter === 'ALL'
                  ? 'Aproveitamento normalizado ao longo do tempo (%)'
                  : evolBoardFilter === 'FUVEST'
                    ? 'Nota FUVEST ao longo do tempo (/50 estimativa)'
                    : `Nota ${EXAM_BOARD_META[evolBoardFilter].short} ao longo do tempo`}
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={evolutionEssays}>
                    <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="done_date" tickFormatter={(v) => formatDateBR(String(v)).slice(0, 5)} tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis
                      domain={[
                        0,
                        evolBoardFilter === 'ALL'
                          ? 100
                          : evolBoardFilter === 'UNIRV'
                            ? 8
                            : evolBoardFilter === 'UFG'
                              ? 24
                              : evolBoardFilter === 'FUVEST'
                                ? 50
                                : 1000,
                      ]}
                      tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }}
                      formatter={(_val: unknown, _name: unknown, props: { payload?: Essay & { normalizedPct?: number } }) => {
                        const p = props?.payload;
                        if (!p) return ['', ''];
                        return [`${formatEssayScore(p.total, p.max_score, p.exam_board)} (${p.normalizedPct ?? 0}%)`, p.exam_board ?? 'ENEM'];
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey={evolBoardFilter === 'ALL' ? 'normalizedPct' : 'total'}
                      name={evolBoardFilter === 'ALL' ? 'Aproveitamento %' : 'Nota'}
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {evolBoardFilter === 'FUVEST' ? (
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-base font-semibold">Média FUVEST por quesito (pesos 3-2-3-2)</h3>
                  {fuvestCriterionAverages.weakestKey && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)] text-[11px] font-semibold">
                      Mais fraco: {fuvestCriterionAverages.items.find((i) => i.key === fuvestCriterionAverages.weakestKey)?.code}
                    </span>
                  )}
                </div>
                {fuvestCriterionAverages.items.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-[var(--text-tertiary)]">
                    Sem redações FUVEST corrigidas para exibir quesitos.
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={fuvestCriterionAverages.items}>
                        <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="code" tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 100]} tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }}
                          formatter={(val: unknown, _name: unknown, props: { payload?: (typeof fuvestCriterionAverages.items)[number] }) => {
                            const p = props?.payload;
                            return [`${val}% · S médio ${p?.mediaPonderada ?? 0} (nível ${p?.mediaNivel ?? 0})`, p?.short ?? 'Quesito'];
                          }}
                        />
                        <Bar dataKey="pct" name="Aproveitamento %" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
                <h3 className="text-base font-semibold">Média por competência ENEM (C1–C5)</h3>
                {compAverages.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-[var(--text-tertiary)]">
                    Sem redações ENEM corrigidas para exibir competências.
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={compAverages}>
                        <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="comp" tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} axisLine={false} tickLine={false} />
                        <YAxis domain={[0, 200]} tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-hairline)', borderRadius: 12, fontSize: 12 }} />
                        <Bar dataKey="media" name="Média" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            )}

            {evolBoardFilter === 'ALL' && fuvestCriterionAverages.items.length > 0 && (
              <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3 lg:col-span-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-base font-semibold">Média FUVEST por quesito ponderado (pesos 3-2-3-2)</h3>
                  {fuvestCriterionAverages.weakestKey && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)] text-[11px] font-semibold">
                      Ponto mais fraco ponderado: {fuvestCriterionAverages.items.find((i) => i.key === fuvestCriterionAverages.weakestKey)?.short}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  {fuvestCriterionAverages.items.map((item) => {
                    const isWeakest = item.key === fuvestCriterionAverages.weakestKey;
                    return (
                      <div
                        key={item.key}
                        className={`p-3.5 rounded-2xl border ${
                          isWeakest
                            ? 'bg-[var(--semantic-warning)]/10 border-[var(--semantic-warning)]/40'
                            : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span>{item.code}</span>
                          <span className="font-mono-tabular text-[#F59E0B]">{item.pct}%</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 line-clamp-1">{item.short}</div>
                        <div className="text-[10px] font-mono-tabular text-[var(--text-tertiary)] mt-1">
                          S médio {item.mediaPonderada} · Nível {item.mediaNivel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3 lg:col-span-2">
              <h3 className="text-base font-semibold">Média por corretor</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {graders.map((g) => {
                  const gPct = (g as EssayGrader & { avg_percent?: number | null }).avg_percent;
                  return (
                    <div key={g.id} className="p-4 rounded-2xl bg-[var(--surface-2)] flex items-center justify-between">
                      <div>
                        <div className="text-sm font-semibold">{g.name}</div>
                        <div className="text-xs text-[var(--text-secondary)]">{g.essay_count ?? 0} redações</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xl font-mono-tabular font-bold text-[var(--accent)]">
                          {g.avg_total ? Math.round(g.avg_total) : gPct ? `${Math.round(gPct)}%` : '—'}
                        </div>
                        {g.avg_total && gPct ? (
                          <div className="text-[10px] text-[var(--text-tertiary)]">{Math.round(gPct)}% geral</div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CORRETORES */}
      {tab === 'corretores' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {graders.map((g) => (
            <div key={g.id} className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0"
                    style={{ backgroundColor: g.color }}
                  >
                    {g.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold truncate">{g.name}</h4>
                    <span className="text-xs text-[var(--text-secondary)] capitalize">{g.type}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={`Editar ${g.name}`} onClick={() => openNewGrader(g)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remover ${g.name}`}
                    onClick={async () => {
                      await api.del(`/graders/${g.id}?mode=nullify`);
                      bumpData();
                      pushToast({ message: 'Corretor removido.', tone: 'info' });
                    }}
                    className="p-1.5 rounded-full hover:bg-[var(--surface-2)] hover:text-[var(--semantic-error)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--border-hairline)]">
                <span className="text-[var(--text-secondary)]">{g.essay_count ?? 0} redações corrigidas</span>
                <span className="font-mono-tabular font-semibold">Média: {g.avg_total ? Math.round(g.avg_total) : '—'}</span>
              </div>
            </div>
          ))}
        </div>
      )}
        </motion.div>
      </AnimatePresence>

      {/* MODAL PADRONIZADO: ADICIONAR / EDITAR REDAÇÃO */}
      <StandardEssayModal
        open={essayModalOpen}
        onClose={() => setEssayModalOpen(false)}
        editingEssay={editingEssay}
        graders={graders}
        axes={axes}
        repertoires={repertoires}
        usedThemes={usedThemes}
        defaultBoard={modalDefaultBoard}
        defaultOrigin={modalDefaultOrigin}
        allowSaveAndAnother
        externalSelectedGraderId={modalSelectedGraderId}
        initialTheme={modalInitialTheme}
        onGraderCreated={(created) => setGraders((prev) => [created, ...prev])}
        onSaved={() => {
          loadData();
        }}
      />

      {/* MODAL: ADICIONAR / EDITAR CORRETOR */}
      <SpringModal
        open={graderModalOpen}
        onClose={() => setGraderModalOpen(false)}
        ariaLabel="Adicionar corretor"
        zIndexClass="z-[85]"
        panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 max-h-[90vh] overflow-y-auto"
      >
        <form onSubmit={handleSaveGrader} className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">{editingGrader ? 'Editar corretor' : 'Adicionar corretor'}</h3>
            <button type="button" aria-label="Fechar corretor" onClick={() => setGraderModalOpen(false)} className="p-1.5 rounded-full hover:bg-[var(--surface-2)]">
              <X className="w-4 h-4" />
            </button>
          </div>

            {graderErr && <p className="text-xs text-[var(--semantic-error)]">{graderErr}</p>}

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Nome do corretor *</label>
              <input type="text" required value={graderName} onChange={(e) => setGraderName(e.target.value)} placeholder="Ex.: Prof. Ricardo" className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Tipo</label>
                <LiquidSelect
                  ariaLabel="Tipo do corretor"
                  value={graderType}
                  onChange={(v) => setGraderType(v as EssayGrader['type'])}
                  options={[
                    { value: 'professor', label: 'Professor(a)' },
                    { value: 'plataforma', label: 'Plataforma' },
                    { value: 'cursinho', label: 'Cursinho' },
                    { value: 'colega', label: 'Colega' },
                    { value: 'autocorrecao', label: 'Autocorreção' },
                    { value: 'ia', label: 'IA' },
                    { value: 'outro', label: 'Outro' },
                  ]}
                  className="w-full"
                />
              </div>
              <ColorPicker
                label="Cor"
                value={graderColor}
                onChange={setGraderColor}
                presets={SUBJECT_COLOR_PALETTE.slice(0, 8)}
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Observações</label>
              <input type="text" value={graderNotes} onChange={(e) => setGraderNotes(e.target.value)} className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] px-3 py-2 text-sm" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGraderModalOpen(false)} className="px-4 py-2 rounded-full text-xs border border-[var(--border-hairline)]">Cancelar</button>
              <button type="submit" className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold">Salvar corretor</button>
            </div>
          </form>
      </SpringModal>

      {/* MODAL: DETALHE E VISUALIZADOR DE REDAÇÃO */}
      <SpringModal
        open={Boolean(detailEssay)}
        onClose={() => setDetailEssay(null)}
        ariaLabel="Detalhe da redação"
        zIndexClass="z-[80]"
        panelClassName="w-full max-w-5xl h-[88vh] rounded-[24px] liquid-modal flex flex-col overflow-hidden"
      >
        {detailEssay && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-0.5">
                  <BoardBadge board={detailEssay.exam_board ?? 'ENEM'} />
                  <span className="text-xs text-[var(--text-secondary)]">
                    {formatDateBR(detailEssay.done_date)} · {detailEssay.grader_name || 'Sem corretor'}
                    {detailEssay.axis_name ? ` · ${detailEssay.axis_name}` : ''}
                  </span>
                </div>
                <h3 className="text-base font-bold truncate">{detailEssay.theme}</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" onClick={() => { setDetailEssay(null); openEditEssay(detailEssay); }} className="px-3 py-1.5 rounded-full border border-[var(--border-hairline)] text-xs">
                  Editar
                </button>
                <button type="button" aria-label="Fechar visualizador" onClick={() => setDetailEssay(null)} className="p-2 rounded-full hover:bg-[var(--surface-2)]">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* File Viewer */}
              <div className="lg:col-span-7 bg-[var(--bg-base)] border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] flex flex-col overflow-hidden">
                {detailEssay.files && detailEssay.files.length > 0 ? (
                  <>
                    <div className="px-4 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <button type="button" disabled={activeFileIdx === 0} onClick={() => setActiveFileIdx((i) => i - 1)} className="p-1 disabled:opacity-30"><ChevronLeft className="w-4 h-4" /></button>
                        <span>Página {activeFileIdx + 1} de {detailEssay.files.length}</span>
                        <button type="button" disabled={activeFileIdx >= detailEssay.files.length - 1} onClick={() => setActiveFileIdx((i) => i + 1)} className="p-1 disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setImgZoom((z) => Math.max(0.5, z - 0.2))} className="p-1"><ZoomOut className="w-4 h-4" /></button>
                        <button type="button" onClick={() => setImgZoom((z) => Math.min(3, z + 0.2))} className="p-1"><ZoomIn className="w-4 h-4" /></button>
                        <button type="button" onClick={() => setImgRotate((r) => (r + 90) % 360)} className="p-1"><RotateCw className="w-4 h-4" /></button>
                        <ApiFileAnchor
                          apiPath={`/api/files/essay/${detailEssay.files[activeFileIdx].id}?download=1`}
                          download
                          downloadFilename={detailEssay.files[activeFileIdx].original_name}
                          className="p-1"
                        >
                          <Download className="w-4 h-4" />
                        </ApiFileAnchor>
                      </div>
                    </div>
                    <div className="flex-1 overflow-auto flex items-center justify-center p-4">
                      {detailEssay.files[activeFileIdx].mime === 'application/pdf' ? (
                        <ApiFileIframe
                          title={detailEssay.files[activeFileIdx].original_name}
                          apiPath={`/api/files/essay/${detailEssay.files[activeFileIdx].id}`}
                          className="w-full h-full rounded-xl border-0"
                        />
                      ) : (
                        <ApiFileImage
                          apiPath={`/api/files/essay/${detailEssay.files[activeFileIdx].id}`}
                          alt={detailEssay.files[activeFileIdx].original_name}
                          style={{ transform: `scale(${imgZoom}) rotate(${imgRotate}deg)` }}
                          className="max-w-full max-h-full object-contain transition-transform"
                        />
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-[var(--text-tertiary)] space-y-2">
                    <FileText className="w-10 h-10" />
                    <p className="text-xs">Nenhum arquivo anexado nesta redação.</p>
                  </div>
                )}
              </div>

              {/* Scores & Comparative */}
              <div className="lg:col-span-5 p-6 overflow-y-auto space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs text-[var(--text-secondary)]">Nota Final</span>
                    <div className={`text-3xl font-mono-tabular font-bold ${bandClass(detailEssay.total, detailEssay.exam_board ?? 'ENEM')}`}>
                      {formatEssayScore(detailEssay.total, detailEssay.max_score, detailEssay.exam_board ?? 'ENEM')}
                    </div>
                  </div>
                  {detailEssay.previous && detailEssay.total !== null && detailEssay.previous.total !== null && (
                    <div className="text-right">
                      <span className="text-xs text-[var(--text-secondary)]">vs anterior ({detailEssay.exam_board ?? 'ENEM'})</span>
                      <div className={`text-sm font-mono-tabular font-semibold ${detailEssay.total >= detailEssay.previous.total ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-error)]'}`}>
                        {detailEssay.total - detailEssay.previous.total >= 0
                          ? `+${(detailEssay.total - detailEssay.previous.total).toFixed(detailEssay.exam_board === 'ENEM' || !detailEssay.exam_board ? 0 : 1)}`
                          : (detailEssay.total - detailEssay.previous.total).toFixed(detailEssay.exam_board === 'ENEM' || !detailEssay.exam_board ? 0 : 1)}{' '}
                        pts
                      </div>
                    </div>
                  )}
                </div>

                {(detailEssay.exam_board === 'UNIRV' || detailEssay.exam_board === 'UFG' || detailEssay.exam_board === 'FUVEST') ? (
                  <BoardRubricDetail essay={detailEssay} />
                ) : (
                  <div className="space-y-2.5">
                    {COMPETENCIES.map((c) => {
                      const val = detailEssay[c.key];
                      const prevVal = detailEssay.previous?.[c.key];
                      const delta = val !== null && prevVal !== null && prevVal !== undefined ? val - prevVal : null;
                      const cComment = detailEssay[`${c.key}_comment` as keyof Essay] as string | null | undefined;
                      return (
                        <div key={c.key} className="p-3 rounded-xl bg-[var(--surface-2)] space-y-1.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="text-xs font-bold">{c.code} · {c.short}</div>
                            </div>
                            <div className="flex items-center gap-2 font-mono-tabular">
                              {delta !== null && delta !== 0 && (
                                <span className={`text-xs ${delta > 0 ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-error)]'}`}>
                                  {delta > 0 ? `+${delta}` : delta}
                                </span>
                              )}
                              <span className="text-base font-bold">{val ?? '—'}</span>
                            </div>
                          </div>
                          {cComment && (
                            <div className="flex items-start gap-1.5 pt-1 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-secondary)] leading-relaxed">
                              <MessageSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                              <span>{cComment}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {detailEssay.comment && (
                  <div className="p-3 rounded-xl bg-[var(--surface-2)] space-y-1">
                    <div className="text-xs font-semibold text-[var(--text-secondary)]">Comentário geral</div>
                    <p className="text-xs leading-relaxed">{detailEssay.comment}</p>
                  </div>
                )}

                {detailEssay.repertoires && detailEssay.repertoires.length > 0 && (
                  <div className="p-3 rounded-xl bg-[var(--surface-2)] space-y-2">
                    <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-[var(--accent)]" /> Repertórios utilizados
                    </div>
                    <div className="space-y-1.5">
                      {detailEssay.repertoires.map((r) => (
                        <div key={`${r.repertoire_id}-${r.role}`} className="text-xs flex items-center justify-between gap-2">
                          <span className="truncate">
                            <strong className="uppercase text-[var(--accent)] mr-1.5">{r.role}</strong>
                            {r.title || `#${r.repertoire_id}`}
                          </span>
                          {r.author_source && <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">{r.author_source}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </SpringModal>
    </div>
  );
}
