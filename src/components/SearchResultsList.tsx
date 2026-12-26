import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookMarked,
  BookOpen,
  Calendar,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Coffee,
  Compass,
  Download,
  FileText,
  Flag,
  Flame,
  FolderPlus,
  GraduationCap,
  HardDrive,
  HelpCircle,
  Highlighter,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Maximize2,
  Moon,
  Palette,
  Pause,
  Play,
  Quote,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  SunMoon,
  Target,
  Timer,
  Trash2,
  TrendingUp,
  Trophy,
  Upload,
  User,
  UserPlus,
  Volume2,
  Zap,
  History,
  X,
} from 'lucide-react';
import type { ActionDefinition, ActionIconName, ParsedActionParams, RankActionsResult, RankedActionItem } from '../shared/searchActions';
import type { SearchResult } from '../shared/types';
import type { SearchTypeFilter, StaticSearchHit } from '../hooks/useGlobalSearch';

const ICON_MAP: Record<ActionIconName, React.ComponentType<{ className?: string }>> = {
  CheckSquare,
  CalendarPlus,
  FileText,
  UserPlus,
  ClipboardCheck,
  BookOpen,
  Highlighter,
  Quote,
  Layers,
  BookMarked,
  AlertCircle,
  Target,
  Flag,
  Flame,
  Moon,
  Clock,
  Coffee,
  FolderPlus,
  RefreshCw,
  Play,
  Pause,
  Square,
  Maximize2,
  Timer,
  LayoutDashboard,
  Calendar,
  GraduationCap,
  Compass,
  RotateCcw,
  Library,
  BarChart3,
  TrendingUp,
  HardDrive,
  Settings,
  Trash2,
  Trophy,
  SunMoon,
  Sun,
  Palette,
  LayoutGrid,
  SlidersHorizontal,
  CalendarDays,
  User,
  Volume2,
  Smartphone,
  Sparkles,
  Upload,
  ShieldAlert,
  HelpCircle,
  Download,
};

export function renderActionIcon(name: ActionIconName, className = 'w-4 h-4') {
  const IconComp = ICON_MAP[name] || Zap;
  return <IconComp className={className} />;
}

export type FlatSearchOption =
  | {
      flatId: string;
      kind: 'action';
      item: RankedActionItem;
    }
  | {
      flatId: string;
      kind: 'quick-action';
      action: ActionDefinition;
    }
  | {
      flatId: string;
      kind: 'subject';
      subject: SearchResult['subjects'][number];
    }
  | {
      flatId: string;
      kind: 'navigate';
      route: string;
      label: string;
    };

export interface SearchSectionView {
  key: SearchTypeFilter;
  title: string;
  items: Array<{
    flatOption: FlatSearchOption;
    title: string;
    subtitle?: string | null;
    rightMeta?: string | null;
    dotColor?: string | null;
    icon?: React.ReactNode;
    badge?: string | null;
    actionMeta?: {
      item: RankedActionItem;
    };
  }>;
}

const FILTER_LABELS: Partial<Record<SearchTypeFilter, string>> = {
  all: 'Tudo',
  actions: 'Ações',
  subjects: 'Matérias',
  essays: 'Redações',
  exams: 'Simulados',
  exam_sessions: 'Pastas',
  custom_templates: 'Modelos',
  exam_questions: 'Questões',
  tasks: 'Tarefas',
  events: 'Eventos',
  books: 'Livros',
  highlights: 'Destaques',
  repertoires: 'Repertórios',
  axes: 'Eixos',
  errors: 'Erros',
  ddays: 'D-days',
  graders: 'Corretores',
  library: 'Biblioteca',
  study_sessions: 'Sessões',
  checkins: 'Check-ins',
  day_offs: 'Folgas',
  static: 'Navegação',
};

function stripNorm(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q || !text) return <>{text}</>;
  const normText = stripNorm(text);
  const tokens = stripNorm(q)
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return <>{text}</>;

  // Find non-overlapping spans in stripped string (indices align for most Latin words)
  const ranges: Array<[number, number]> = [];
  for (const tok of tokens) {
    let idx = normText.indexOf(tok);
    while (idx !== -1) {
      ranges.push([idx, idx + tok.length]);
      idx = normText.indexOf(tok, idx + tok.length);
    }
  }
  if (ranges.length === 0) return <>{text}</>;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    if (merged.length === 0 || r[0] > merged[merged.length - 1][1]) {
      merged.push([...r]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], r[1]);
    }
  }

  const out: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < merged.length; i++) {
    const [start, end] = merged[i];
    if (start > cursor) {
      out.push(text.slice(cursor, start));
    }
    out.push(
      <mark key={`${start}-${i}`} className="bg-[var(--accent)]/15 text-[var(--accent)] rounded px-0.5 font-medium">
        {text.slice(start, Math.min(text.length, end))}
      </mark>
    );
    cursor = Math.min(text.length, end);
  }
  if (cursor < text.length) out.push(text.slice(cursor));
  return <>{out}</>;
}

function ParamPills({ params, accepted }: { params: ParsedActionParams; accepted?: readonly string[] }) {
  const pills: Array<{ key: string; label: string }> = [];
  const allow = (k: string) => !accepted || accepted.includes(k as never);

  if (params.title && allow('title')) {
    pills.push({ key: 'title', label: `Título: ${params.title}` });
  }
  if ((params.dateLabel || params.date) && allow('date')) {
    pills.push({ key: 'date', label: `Data: ${params.dateLabel || params.date}` });
  }
  if (params.time && (allow('time') || allow('endTime'))) {
    const timeVal = params.endTime ? `${params.time}–${params.endTime}` : params.time;
    pills.push({ key: 'time', label: `Hora: ${timeVal}` });
  }
  if (params.durationLabel && allow('duration')) {
    pills.push({ key: 'duration', label: `Duração: ${params.durationLabel}` });
  }
  if (params.subject && allow('subject')) {
    pills.push({ key: 'subject', label: `Matéria: ${params.subject.name}` });
  }
  if (params.range && allow('range')) {
    const rLabels: Record<string, string> = {
      day: 'Hoje',
      week: 'Semana',
      month: 'Mês',
      cycle: 'Ciclo',
      all: 'Tudo',
    };
    pills.push({ key: 'range', label: `Período: ${rLabels[params.range] || params.range}` });
  }

  const visible = pills.slice(0, 4);
  if (visible.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1 mt-1">
      {visible.map((p) => (
        <span
          key={p.key}
          className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--accent)]/12 text-[var(--accent)] border border-[var(--accent)]/20"
        >
          {p.label}
        </span>
      ))}
    </div>
  );
}

export function buildSearchModel(
  query: string,
  actionResult: RankActionsResult,
  results: SearchResult | null,
  staticHits: StaticSearchHit[],
  topQuickActions: ActionDefinition[],
  activeFilter: SearchTypeFilter
): {
  sections: SearchSectionView[];
  availableFilters: Array<{ key: SearchTypeFilter; label: string; count: number }>;
  flatOptions: FlatSearchOption[];
  totalEntities: number;
} {
  if (!query.trim()) {
    const quickSec: SearchSectionView = {
      key: 'actions',
      title: 'Ações rápidas',
      items: topQuickActions.map((act) => ({
        flatOption: { flatId: `qa-${act.id}`, kind: 'quick-action', action: act },
        title: act.label,
        subtitle: act.subtitle,
        badge: act.group,
        icon: (
          <span className="w-7 h-7 rounded-full bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
            {renderActionIcon(act.icon, 'w-3.5 h-3.5')}
          </span>
        ),
      })),
    };
    const navShortcuts: SearchSectionView = {
      key: 'static',
      title: 'Atalhos de navegação',
      items: [
        { route: '/rendimento', title: 'Rendimento (Sono, Madrugada & Carga)', icon: <TrendingUp className="w-4 h-4 text-[var(--accent)]" /> },
        { route: '/leituras', title: 'Leituras e Acervo', icon: <BookOpen className="w-4 h-4 text-[var(--accent)]" /> },
        { route: '/repertorios', title: 'Eixos Temáticos e Repertórios', icon: <Quote className="w-4 h-4 text-[var(--accent)]" /> },
        { route: '/redacoes', title: 'Redações e Corretores', icon: <FileText className="w-4 h-4 text-[var(--accent)]" /> },
        { route: '/enem', title: 'Provas Anteriores (ENEM, UniRV, UFG e FUVEST)', icon: <ClipboardCheck className="w-4 h-4 text-[var(--accent)]" /> },
        { route: '/backup', title: 'Backups e Restauração', icon: <HardDrive className="w-4 h-4 text-[var(--accent)]" /> },
      ].map((nav) => ({
        flatOption: { flatId: `nav-${nav.route}`, kind: 'navigate', route: nav.route, label: nav.title },
        title: nav.title,
        icon: nav.icon,
      })),
    };
    const sections = [quickSec, navShortcuts].filter((s) => s.items.length > 0);
    return {
      sections,
      availableFilters: [],
      flatOptions: sections.flatMap((s) => s.items.map((i) => i.flatOption)),
      totalEntities: 0,
    };
  }

  const entitySections: SearchSectionView[] = [];

  if (results) {
    if (results.subjects.length > 0) {
      entitySections.push({
        key: 'subjects',
        title: 'Matérias (clique para iniciar timer)',
        items: results.subjects.map((s) => ({
          flatOption: { flatId: `sub-${s.id}`, kind: 'subject', subject: s },
          title: s.name,
          subtitle: s.area,
          dotColor: s.color,
          rightMeta: 'Iniciar timer',
        })),
      });
    }
    if (results.essays.length > 0) {
      entitySections.push({
        key: 'essays',
        title: 'Redações',
        items: results.essays.map((e) => ({
          flatOption: { flatId: `ess-${e.id}`, kind: 'navigate', route: `/redacoes?open=${e.id}`, label: e.theme },
          title: e.theme,
          subtitle: e.snippet || (e.grader_name ? `Corretor: ${e.grader_name}` : e.done_date),
          rightMeta: e.total !== null ? String(e.total) : 'Rascunho',
          icon: <FileText className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.exams.length > 0) {
      entitySections.push({
        key: 'exams',
        title: 'Simulados e Provas Anteriores',
        items: results.exams.map((ex) => {
          const route =
            ex.exam_board === 'FUVEST'
              ? ex.exam_edition
                ? `/enem?board=fuvest&edition=${encodeURIComponent(ex.exam_edition)}`
                : '/enem?board=fuvest'
              : ex.exam_board === 'UNIRV'
                ? ex.exam_edition
                  ? `/enem?board=unirv&edition=${encodeURIComponent(ex.exam_edition)}`
                  : '/enem?board=unirv'
                : ex.exam_board === 'UFG'
                  ? ex.exam_edition
                    ? `/enem?board=ufg&edition=${encodeURIComponent(ex.exam_edition)}`
                    : '/enem?board=ufg'
                  : ex.enem_year
                    ? `/enem?year=${ex.enem_year}`
                    : `/simulados/${ex.id}`;
          return {
            flatOption: { flatId: `ex-${ex.id}`, kind: 'navigate', route, label: ex.name },
            title: ex.name,
            subtitle: ex.snippet || (ex.exam_board ? `${ex.exam_board}${ex.exam_edition ? ` · ${ex.exam_edition}` : ''}` : null),
            rightMeta: ex.date,
            icon: <ClipboardCheck className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
          };
        }),
      });
    }
    if (results.exam_sessions?.length > 0) {
      entitySections.push({
        key: 'exam_sessions',
        title: 'Sessões / Pastas de Simulados',
        items: results.exam_sessions.map((es) => ({
          flatOption: { flatId: `exs-${es.id}`, kind: 'navigate', route: '/simulados', label: es.name },
          title: es.name,
          dotColor: es.color,
          icon: <FolderPlus className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.custom_templates && results.custom_templates.length > 0) {
      entitySections.push({
        key: 'custom_templates',
        title: 'Modelos Personalizados',
        items: results.custom_templates.map((tpl) => ({
          flatOption: {
            flatId: `ctpl-${tpl.id}`,
            kind: 'navigate',
            route: `/simulados?customTemplate=${tpl.id}`,
            label: tpl.name,
          },
          title: tpl.name,
          subtitle: [tpl.board_name, tpl.institution, `${tpl.total_questions} q.`].filter(Boolean).join(' · '),
          dotColor: tpl.color,
          icon: <Sparkles className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.exam_questions?.length > 0) {
      entitySections.push({
        key: 'exam_questions',
        title: 'Banco de Questões',
        items: results.exam_questions.map((eq) => {
          const destRoute = eq.exam_id
            ? `/simulados/${eq.exam_id}`
            : '/ofensiva';
          const qPrefix = eq.question_number ? `Q.${eq.question_number}` : `Questão #${eq.id}`;
          const diffText =
            eq.difficulty === 'facil' ? 'Fácil' : eq.difficulty === 'dificil' ? 'Difícil' : 'Média';
          const diffDotColor =
            eq.difficulty === 'facil' ? '#22C55E' : eq.difficulty === 'dificil' ? '#EF4444' : '#F59E0B';
          return {
            flatOption: {
              flatId: `eq-${eq.id}`,
              kind: 'navigate',
              route: destRoute,
              label: `${qPrefix} — ${eq.statement.slice(0, 60)}`,
            },
            title: `${qPrefix}${eq.topic_title ? ` · ${eq.topic_title}` : ''}`,
            subtitle: eq.snippet || eq.statement.slice(0, 120),
            badge: diffText,
            dotColor: diffDotColor,
            rightMeta: eq.exam_name || eq.practice_file_title || eq.area || undefined,
            icon: <BookOpen className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
          };
        }),
      });
    }
    if (results.tasks.length > 0) {
      entitySections.push({
        key: 'tasks',
        title: 'Tarefas',
        items: results.tasks.map((t) => ({
          flatOption: { flatId: `tsk-${t.id}`, kind: 'navigate', route: '/todo', label: t.title },
          title: t.title,
          subtitle: t.snippet || (t.subject_name ? `${t.subject_name} · ${t.date}` : t.date),
          dotColor: t.subject_color || null,
          rightMeta: t.done ? 'Feita' : t.start_time || t.date,
          icon: <CheckSquare className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.events?.length > 0) {
      entitySections.push({
        key: 'events',
        title: 'Eventos do Calendário',
        items: results.events.map((ev) => ({
          flatOption: { flatId: `ev-${ev.id}`, kind: 'navigate', route: '/calendario', label: ev.title },
          title: ev.title,
          subtitle: ev.snippet || ev.category,
          dotColor: ev.color,
          rightMeta: ev.start_time ? `${ev.start_date} · ${ev.start_time}` : ev.start_date,
          icon: <Calendar className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.books.length > 0) {
      entitySections.push({
        key: 'books',
        title: 'Livros',
        items: results.books.map((b) => ({
          flatOption: { flatId: `bk-${b.id}`, kind: 'navigate', route: `/leituras?bookId=${b.id}`, label: b.title },
          title: b.title,
          subtitle: b.snippet || b.author,
          rightMeta: b.total_pages ? `${b.current_page ?? 0}/${b.total_pages}p` : null,
          icon: <BookOpen className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.highlights?.length > 0) {
      entitySections.push({
        key: 'highlights',
        title: 'Destaques de Leitura',
        items: results.highlights.map((h) => ({
          flatOption: { flatId: `hl-${h.id}`, kind: 'navigate', route: `/leituras?bookId=${h.book_id}`, label: h.quote },
          title: h.quote,
          subtitle: h.snippet || h.book_title,
          rightMeta: h.page ? `p. ${h.page}` : null,
          icon: <Highlighter className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.repertoires?.length > 0) {
      entitySections.push({
        key: 'repertoires',
        title: 'Repertórios',
        items: results.repertoires.map((r) => ({
          flatOption: { flatId: `rep-${r.id}`, kind: 'navigate', route: `/repertorios?axisId=${r.axis_id}`, label: r.title },
          title: r.title,
          subtitle: r.snippet || r.author_source,
          rightMeta: r.axis_name || r.category,
          icon: <Quote className="w-4 h-4 text-[var(--accent)] shrink-0" />,
        })),
      });
    }
    if (results.axes?.length > 0) {
      entitySections.push({
        key: 'axes',
        title: 'Eixos Temáticos',
        items: results.axes.map((a) => ({
          flatOption: { flatId: `ax-${a.id}`, kind: 'navigate', route: `/repertorios?axisId=${a.id}`, label: a.name },
          title: a.name,
          subtitle: a.snippet,
          dotColor: a.color,
          icon: <Layers className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.errors.length > 0) {
      entitySections.push({
        key: 'errors',
        title: 'Caderno de Erros',
        items: results.errors.map((er) => ({
          flatOption: { flatId: `err-${er.id}`, kind: 'navigate', route: '/erros', label: er.topic },
          title: er.topic,
          subtitle: er.snippet || `${er.area} · ${er.origin}`,
          rightMeta: er.board || er.area,
          icon: <AlertCircle className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.ddays?.length > 0) {
      entitySections.push({
        key: 'ddays',
        title: 'D-days (Contagens)',
        items: results.ddays.map((d) => ({
          flatOption: { flatId: `dd-${d.id}`, kind: 'navigate', route: '/calendario', label: d.title },
          title: d.title,
          dotColor: d.color,
          rightMeta: d.date,
          icon: <Flag className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.graders?.length > 0) {
      entitySections.push({
        key: 'graders',
        title: 'Corretores',
        items: results.graders.map((gr) => ({
          flatOption: { flatId: `gr-${gr.id}`, kind: 'navigate', route: '/redacoes', label: gr.name },
          title: gr.name,
          subtitle: gr.snippet || gr.type,
          dotColor: gr.color,
          icon: <UserPlus className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.library?.length > 0) {
      entitySections.push({
        key: 'library',
        title: 'Biblioteca',
        items: results.library.map((l) => ({
          flatOption: { flatId: `lib-${l.id}`, kind: 'navigate', route: '/biblioteca', label: l.title },
          title: l.title,
          subtitle: l.snippet || l.kind,
          icon: <Library className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.study_sessions?.length > 0) {
      entitySections.push({
        key: 'study_sessions',
        title: 'Notas de Sessões de Estudo',
        items: results.study_sessions.map((ss) => ({
          flatOption: { flatId: `ss-${ss.id}`, kind: 'navigate', route: '/timer', label: ss.note },
          title: ss.note,
          subtitle: ss.subject_name || undefined,
          dotColor: ss.subject_color || null,
          rightMeta: ss.study_day,
          icon: <Clock className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.checkins?.length > 0) {
      entitySections.push({
        key: 'checkins',
        title: 'Check-ins de Sono e Energia',
        items: results.checkins.map((c) => ({
          flatOption: { flatId: `chk-${c.date}`, kind: 'navigate', route: '/rendimento', label: c.date },
          title: `Check-in ${c.date}`,
          subtitle: c.snippet || (c.sleep_hours ? `${c.sleep_hours}h de sono` : null),
          icon: <Moon className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
    if (results.day_offs?.length > 0) {
      entitySections.push({
        key: 'day_offs',
        title: 'Dias Livres / Folgas',
        items: results.day_offs.map((d) => ({
          flatOption: { flatId: `do-${d.date}`, kind: 'navigate', route: '/calendario', label: d.date },
          title: `Dia livre (${d.date})`,
          subtitle: d.note,
          icon: <Coffee className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
        })),
      });
    }
  }

  if (staticHits.length > 0) {
    entitySections.push({
      key: 'static',
      title: 'Páginas, Marcos e Conquistas',
      items: staticHits.map((sh) => ({
        flatOption: { flatId: sh.id, kind: 'navigate', route: sh.route, label: sh.title },
        title: sh.title,
        subtitle: sh.subtitle,
        badge: sh.badge,
        icon: <Compass className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" />,
      })),
    });
  }

  const totalEntities = entitySections.reduce((acc, s) => acc + s.items.length, 0);
  const actionsFirst = actionResult.hasActionVerb || totalEntities === 0;

  const visibleActions =
    actionResult.items.length > 0
      ? actionsFirst || activeFilter === 'actions'
        ? actionResult.items
        : actionResult.items.slice(0, 3)
      : [];

  const actionSection: SearchSectionView | null =
    visibleActions.length > 0
      ? {
          key: 'actions',
          title: actionResult.verbOnly && actionResult.verbKind === 'create' ? 'O que você quer adicionar?' : 'Ações',
          items: visibleActions.map((item) => ({
            flatOption: { flatId: `act-${item.action.id}`, kind: 'action', item },
            title: item.action.label,
            subtitle: item.action.subtitle,
            badge: item.action.group,
            actionMeta: { item },
            icon: (
              <span className="w-7 h-7 rounded-full bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
                {renderActionIcon(item.action.icon, 'w-3.5 h-3.5')}
              </span>
            ),
          })),
        }
      : null;

  const allUnfilteredSections: SearchSectionView[] = [];
  if (actionSection && actionsFirst) allUnfilteredSections.push(actionSection);
  allUnfilteredSections.push(...entitySections);
  if (actionSection && !actionsFirst) allUnfilteredSections.push(actionSection);

  const availableFilters: Array<{ key: SearchTypeFilter; label: string; count: number }> = [];
  if (allUnfilteredSections.length >= 2) {
    const totalAll = allUnfilteredSections.reduce((sum, s) => sum + s.items.length, 0);
    availableFilters.push({ key: 'all', label: 'Tudo', count: totalAll });
    for (const sec of allUnfilteredSections) {
      availableFilters.push({
        key: sec.key,
        label: FILTER_LABELS[sec.key] || sec.title,
        count: sec.items.length,
      });
    }
  }

  const sections =
    activeFilter === 'all' ? allUnfilteredSections : allUnfilteredSections.filter((s) => s.key === activeFilter);

  return {
    sections,
    availableFilters,
    flatOptions: sections.flatMap((s) => s.items.map((i) => i.flatOption)),
    totalEntities,
  };
}

export function getVisibleFlatOptions(
  sections: SearchSectionView[],
  query: string,
  expandedGroups: Record<string, boolean>,
  activeFilter: SearchTypeFilter
): FlatSearchOption[] {
  const hasQ = query.trim().length > 0;
  const flat: FlatSearchOption[] = [];
  for (const sec of sections) {
    const limit =
      sec.key === 'actions' || !hasQ || expandedGroups[sec.key] || activeFilter !== 'all'
        ? sec.items.length
        : 5;
    for (const item of sec.items.slice(0, limit)) {
      flat.push(item.flatOption);
    }
  }
  return flat;
}

interface SearchResultsListProps {
  query: string;
  loading: boolean;
  results: SearchResult | null;
  staticHits: StaticSearchHit[];
  actionResult: RankActionsResult;
  recentQueries: string[];
  topQuickActions: ActionDefinition[];
  activeFilter: SearchTypeFilter;
  onChangeFilter: (f: SearchTypeFilter) => void;
  expandedGroups?: Record<string, boolean>;
  onExpandGroup?: (key: string) => void;
  activeIndex: number;
  onHoverIndex: (idx: number) => void;
  onSelectFlatItem: (opt: FlatSearchOption) => void;
  onPickRecent: (q: string) => void;
  onClearRecent: () => void;
  onSelectSuggestion: (q: string) => void;
  listboxId: string;
}

export function SearchResultsList({
  query,
  loading,
  results,
  staticHits,
  actionResult,
  recentQueries,
  topQuickActions,
  activeFilter,
  onChangeFilter,
  expandedGroups: controlledExpanded,
  onExpandGroup,
  activeIndex,
  onHoverIndex,
  onSelectFlatItem,
  onPickRecent,
  onClearRecent,
  onSelectSuggestion,
  listboxId,
}: SearchResultsListProps) {
  const [internalExpanded, setInternalExpanded] = useState<Record<string, boolean>>({});
  const expandedGroups = controlledExpanded ?? internalExpanded;
  const expandGroup = (key: string) => {
    if (onExpandGroup) onExpandGroup(key);
    else setInternalExpanded((prev) => ({ ...prev, [key]: true }));
  };

  const model = useMemo(
    () => buildSearchModel(query, actionResult, results, staticHits, topQuickActions, activeFilter),
    [query, actionResult, results, staticHits, topQuickActions, activeFilter]
  );

  const flatIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const sec of model.sections) {
      const limit = sec.key === 'actions' || !query.trim() || expandedGroups[sec.key] || activeFilter !== 'all' ? sec.items.length : 5;
      for (const item of sec.items.slice(0, limit)) {
        map.set(item.flatOption.flatId, idx++);
      }
    }
    return map;
  }, [model.sections, expandedGroups, activeFilter, query]);

  const hasTrimmedQuery = query.trim().length > 0;
  const noResultsAtAll = hasTrimmedQuery && !loading && model.sections.length === 0;

  return (
    <div id={listboxId} role="listbox" className="space-y-3">
      {/* Filter chips when >= 2 types have hits */}
      {hasTrimmedQuery && model.availableFilters.length >= 2 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {model.availableFilters.map((f) => {
            const active = activeFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => onChangeFilter(f.key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors border ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent'
                    : 'bg-[var(--surface-2)]/70 text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label} <span className="opacity-70 ml-0.5">{f.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Recent queries when input is empty */}
      {!hasTrimmedQuery && recentQueries.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
              Buscas recentes
            </span>
            <button
              type="button"
              onClick={onClearRecent}
              className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
            >
              <X className="w-3 h-3" /> Limpar
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 px-1">
            {recentQueries.map((rq) => (
              <button
                key={rq}
                type="button"
                onClick={() => onPickRecent(rq)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-[var(--surface-2)]/80 hover:bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors"
              >
                <History className="w-3 h-3 text-[var(--text-tertiary)]" />
                <span className="truncate max-w-[180px]">{rq}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Subtle skeleton while fetching */}
      {hasTrimmedQuery && loading && !results && model.sections.length === 0 && (
        <div className="space-y-2 py-2 px-1" aria-busy="true">
          <div className="h-10 rounded-xl bg-[var(--surface-2)]/70 animate-pulse" />
          <div className="h-10 rounded-xl bg-[var(--surface-2)]/55 animate-pulse" />
          <div className="h-10 rounded-xl bg-[var(--surface-2)]/40 animate-pulse" />
        </div>
      )}

      {/* Rendered Sections */}
      {model.sections.map((sec) => {
        const isExpandable = hasTrimmedQuery && sec.key !== 'actions' && activeFilter === 'all' && sec.items.length > 5;
        const isExpanded = Boolean(expandedGroups[sec.key]);
        const visibleItems = isExpandable && !isExpanded ? sec.items.slice(0, 5) : sec.items;
        const hiddenCount = sec.items.length - visibleItems.length;

        return (
          <div key={sec.key} className="space-y-1">
            <div className="px-2 py-0.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                {sec.title}
              </span>
              {loading && sec.key !== 'actions' && hasTrimmedQuery && (
                <span className="text-[10px] text-[var(--text-tertiary)]">Buscando…</span>
              )}
            </div>

            {visibleItems.map((item) => {
              const idx = flatIndexMap.get(item.flatOption.flatId) ?? -1;
              const isSelected = idx === activeIndex;
              const isAction = Boolean(item.actionMeta) || item.flatOption.kind === 'quick-action';

              return (
                <button
                  key={item.flatOption.flatId}
                  id={`${listboxId}-opt-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => {
                    if (idx >= 0) onHoverIndex(idx);
                  }}
                  onClick={() => onSelectFlatItem(item.flatOption)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-sm flex items-start justify-between gap-2.5 transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent)]/12 ring-1 ring-[var(--accent)]/30'
                      : 'hover:bg-[var(--surface-2)]/75'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {item.dotColor ? (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 mt-1.5"
                        style={{ backgroundColor: item.dotColor }}
                      />
                    ) : (
                      <span className={isAction ? 'shrink-0' : 'shrink-0 mt-0.5'}>{item.icon}</span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          {hasTrimmedQuery && !isAction ? (
                            <HighlightMatch text={item.title} query={query} />
                          ) : (
                            item.title
                          )}
                        </span>
                        {item.badge && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[var(--surface-2)] text-[var(--text-tertiary)] border border-[var(--border-hairline)]">
                            {item.badge}
                          </span>
                        )}
                      </div>

                      {item.subtitle && (
                        <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                          {hasTrimmedQuery ? <HighlightMatch text={item.subtitle} query={query} /> : item.subtitle}
                        </div>
                      )}

                      {item.actionMeta && (
                        <ParamPills
                          params={item.actionMeta.item.params}
                          accepted={item.actionMeta.item.action.params}
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-center">
                    {item.rightMeta && (
                      <span className="text-xs text-[var(--text-tertiary)] font-mono-tabular whitespace-nowrap">
                        {item.rightMeta}
                      </span>
                    )}
                    {isSelected && (
                      <kbd className="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[11px] font-mono bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/25">
                        ↵
                      </kbd>
                    )}
                  </div>
                </button>
              );
            })}

            {isExpandable && hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => expandGroup(sec.key)}
                className="w-full text-left px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Ver mais (+{hiddenCount})
              </button>
            )}
          </div>
        );
      })}

      {/* Friendly Empty Fallback */}
      {noResultsAtAll && (
        <div className="py-6 px-3 text-center space-y-3">
          <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--surface-2)] text-[var(--text-tertiary)]">
            <Search className="w-4 h-4" />
          </div>
          <div className="text-sm text-[var(--text-secondary)]">
            Nada encontrado para <span className="font-medium text-[var(--text-primary)]">“{query.trim()}”</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {['nova tarefa', 'adicionar redação', 'novo simulado', 'mudar formato da data'].map((sug) => (
              <button
                key={sug}
                type="button"
                onClick={() => onSelectSuggestion(sug)}
                className="px-2.5 py-1 rounded-full text-xs bg-[var(--surface-2)]/80 hover:bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)]"
              >
                {sug}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
