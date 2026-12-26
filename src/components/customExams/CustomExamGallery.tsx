import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  Layers,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CUSTOM_STARTER_PRESETS,
  sanitizeTemplateForShare,
  type CustomExamDraft,
  type CustomExamTemplate,
  type CustomPastGroup,
  type CustomStarterPreset,
} from '../../shared/customExam';
import { encodeShareCode } from '../../shared/customScoring';
import { CustomExamIcon } from './CustomExamIcon';
import { SpringModal } from '../MotionPrimitives';

const CustomExamShareImportModal = React.lazy(() =>
  import('./CustomExamShareImportModal').then((m) => ({ default: m.CustomExamShareImportModal }))
);
const CustomEditalImporterModal = React.lazy(() =>
  import('./CustomEditalImporterModal').then((m) => ({ default: m.CustomEditalImporterModal }))
);

function formatDurationLabel(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m === 0) return 'Livre';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}min`;
  if (rem === 0) return `${h}h`;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

export interface CustomExamGalleryProps {
  templates: CustomExamTemplate[];
  loading: boolean;
  mode: 'simulados' | 'past';
  pastGroups?: CustomPastGroup[];
  onCreateNew: () => void;
  onStartFromPreset: (preset: CustomStarterPreset) => void;
  onUseTemplate: (tpl: CustomExamTemplate) => void;
  onEditTemplate: (tpl: CustomExamTemplate) => void;
  onDuplicateTemplate: (tpl: CustomExamTemplate) => void;
  onToggleFavorite: (tpl: CustomExamTemplate) => void;
  onToggleArchive: (tpl: CustomExamTemplate) => void;
  onDeleteTemplate: (tpl: CustomExamTemplate) => void;
  onOpenExam?: (examId: number) => void;
  onRefreshShowArchived?: (show: boolean) => void;
  showArchived?: boolean;
  onImported?: (tpl: CustomExamTemplate) => void;
  onReviewEditalDraft?: (draft: CustomExamDraft) => void;
}

export function CustomExamGallery({
  templates,
  loading,
  mode,
  pastGroups = [],
  onCreateNew,
  onStartFromPreset,
  onUseTemplate,
  onEditTemplate,
  onDuplicateTemplate,
  onToggleFavorite,
  onToggleArchive,
  onDeleteTemplate,
  onOpenExam,
  onRefreshShowArchived,
  showArchived = false,
  onImported,
  onReviewEditalDraft,
}: CustomExamGalleryProps) {
  const [query, setQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [shareTpl, setShareTpl] = useState<CustomExamTemplate | null>(null);
  const [copied, setCopied] = useState<'none' | 'code' | 'json'>('none');
  const [importOpen, setImportOpen] = useState(false);
  const [editalOpen, setEditalOpen] = useState(false);

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (!showArchived && t.archived === 1) return false;
      if (onlyFavorites && t.favorite !== 1) return false;
      if (!q) return true;
      return [t.name, t.board_name ?? '', t.institution ?? '', t.role_or_course ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [templates, query, onlyFavorites, showArchived]);

  const sharePayloadObj = useMemo(() => {
    if (!shareTpl) return null;
    return sanitizeTemplateForShare(shareTpl);
  }, [shareTpl]);

  const shareJsonText = useMemo(() => {
    if (!sharePayloadObj) return '';
    return JSON.stringify(sharePayloadObj, null, 2);
  }, [sharePayloadObj]);

  const shareCompactCode = useMemo(() => {
    if (!sharePayloadObj) return '';
    try {
      return encodeShareCode(sharePayloadObj);
    } catch {
      return '';
    }
  }, [sharePayloadObj]);

  const handleCopyShare = async (kind: 'code' | 'json') => {
    try {
      const value = kind === 'code' ? shareCompactCode : shareJsonText;
      if (!value) return;
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied('none'), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleDownloadShare = () => {
    if (!shareTpl) return;
    const blob = new Blob([shareJsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = shareTpl.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    a.href = url;
    a.download = `${slug || 'modelo-personalizado'}.nexo-exam.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasAnyTemplate = templates.length > 0;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar modelo, banca ou cargo..."
            className="w-full h-9 pl-8 pr-3 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`h-9 px-3 rounded-full text-xs font-medium border flex items-center gap-1.5 transition-colors ${
              onlyFavorites
                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-current' : ''}`} />
            Favoritos
          </button>
          {onRefreshShowArchived && (
            <button
              type="button"
              onClick={() => onRefreshShowArchived(!showArchived)}
              className={`h-9 px-3 rounded-full text-xs font-medium border flex items-center gap-1.5 transition-colors ${
                showArchived
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              Arquivados
            </button>
          )}
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="h-9 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Importar
          </button>
          <button
            type="button"
            onClick={() => setEditalOpen(true)}
            className="h-9 px-3 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            Do edital
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="h-9 px-3.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            Criar modelo
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[1, 2].map((k) => (
            <div
              key={k}
              className="h-32 rounded-2xl bg-[var(--surface-2)]/70 animate-pulse border border-[var(--border-hairline)]"
            />
          ))}
        </div>
      ) : !hasAnyTemplate ? (
        /* Empty state with 4 editable starter presets */
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                Monte qualquer prova do seu jeito
              </div>
              <p className="text-xs text-[var(--text-secondary)] max-w-xl">
                Crie modelos de concursos, vestibulares, provas escolares ou certificações com pesos, anulação de acerto, fases, cortes e redação própria. Tudo funciona integrado ao Nexo.
              </p>
            </div>
            <button
              type="button"
              onClick={onCreateNew}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5 shrink-0 self-start sm:self-center"
            >
              <Plus className="w-3.5 h-3.5" />
              Criar modelo do zero
            </button>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)] mb-2">
              Pontos de partida prontos (editáveis)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CUSTOM_STARTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onStartFromPreset(preset)}
                  className="text-left p-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] hover:border-[var(--accent)]/60 transition-colors group flex items-start gap-3"
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm"
                    style={{ backgroundColor: preset.color }}
                  >
                    <CustomExamIcon icon={preset.icon} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {preset.title}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--text-secondary)]">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                      {preset.subtitle}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : filteredTemplates.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-2)]/40 p-6 text-center text-xs text-[var(--text-tertiary)]">
          Nenhum modelo encontrado com os filtros atuais.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <AnimatePresence initial={false}>
            {filteredTemplates.map((tpl) => {
              const hasLastScore = tpl.last_percent !== null && tpl.last_percent !== undefined;
              const sylTotal = tpl.syllabus_stats?.total ?? 0;
              return (
                <motion.div
                  key={tpl.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-3.5 flex flex-col gap-3 transition-colors hover:border-[var(--accent)]/40 ${
                    tpl.archived === 1 ? 'opacity-70' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm"
                      style={{ backgroundColor: tpl.color }}
                    >
                      <CustomExamIcon icon={tpl.icon} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {tpl.name}
                          </h4>
                          <p className="text-[11px] text-[var(--text-tertiary)] truncate">
                            {[tpl.board_name, tpl.institution, tpl.role_or_course]
                              .filter(Boolean)
                              .join(' · ') || 'Modelo personalizado'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(tpl)}
                          aria-label={tpl.favorite ? 'Remover dos favoritos' : 'Favoritar modelo'}
                          className={`p-1 rounded-full shrink-0 transition-colors ${
                            tpl.favorite
                              ? 'text-amber-400'
                              : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Star className={`w-4 h-4 ${tpl.favorite ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Quick metrics */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="w-3 h-3" />
                      {tpl.total_questions} q.
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatDurationLabel(tpl.total_duration_min)}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[10px] font-semibold">
                      v{tpl.current_version}
                    </span>
                    {hasLastScore ? (
                      <span className="ml-auto font-mono-tabular font-semibold text-[var(--text-primary)]">
                        {tpl.last_score_obtained !== null && tpl.last_score_max !== null
                          ? `${tpl.last_score_obtained}/${tpl.last_score_max} (${Math.round(tpl.last_percent!)}%)`
                          : `${Math.round(tpl.last_percent!)}%`}
                      </span>
                    ) : (
                      <span className="ml-auto text-[var(--text-tertiary)]">Sem tentativas</span>
                    )}
                  </div>

                  {sylTotal > 0 && tpl.syllabus_stats && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)]">
                        <span>Edital ({tpl.syllabus_stats.studied}/{sylTotal})</span>
                        <span>
                          {tpl.syllabus_stats.studied_pct}% estudado · {tpl.syllabus_stats.reviewed_pct}% revisado
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden flex">
                        <div
                          className="h-full transition-all"
                          style={{ width: `${tpl.syllabus_stats.reviewed_pct}%`, backgroundColor: tpl.color }}
                        />
                        <div
                          className="h-full opacity-45 transition-all"
                          style={{
                            width: `${Math.max(0, tpl.syllabus_stats.studied_pct - tpl.syllabus_stats.reviewed_pct)}%`,
                            backgroundColor: tpl.color,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--border-hairline)] mt-auto">
                    <button
                      type="button"
                      onClick={() => onUseTemplate(tpl)}
                      className="h-8 px-3 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Play className="w-3 h-3" />
                      {mode === 'past' ? 'Registrar prova' : 'Usar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditTemplate(tpl)}
                      className="h-8 px-2.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateTemplate(tpl)}
                      aria-label="Duplicar modelo"
                      title="Duplicar"
                      className="h-8 w-8 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareTpl(tpl)}
                      aria-label="Compartilhar estrutura"
                      title="Compartilhar"
                      className="h-8 w-8 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleArchive(tpl)}
                      aria-label={tpl.archived ? 'Desarquivar modelo' : 'Arquivar modelo'}
                      title={tpl.archived ? 'Desarquivar' : 'Arquivar'}
                      className="h-8 w-8 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center"
                    >
                      {tpl.archived ? (
                        <ArchiveRestore className="w-3.5 h-3.5" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTemplate(tpl)}
                      aria-label="Excluir modelo"
                      title="Mover para lixeira"
                      className="h-8 w-8 rounded-full bg-[var(--surface-2)] hover:text-[var(--semantic-error)] flex items-center justify-center ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Quick starter chips when user already has templates */}
      {hasAnyTemplate && !loading && (
        <div className="pt-1 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)] mr-1">
            Começar de modelo:
          </span>
          {CUSTOM_STARTER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onStartFromPreset(preset)}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors"
            >
              + {preset.title}
            </button>
          ))}
        </div>
      )}

      {/* Provas Antigas grouped by banca and year */}
      {mode === 'past' && pastGroups.length > 0 && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
          <h3 className="text-sm font-display font-bold text-[var(--text-primary)]">
            Provas antigas registradas (por banca e ano)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pastGroups.map((grp) => (
              <div
                key={`${grp.board_name}-${grp.year_label}-${grp.template_id}`}
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-3.5 space-y-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: grp.template_color }}
                  >
                    <CustomExamIcon icon={grp.template_icon} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{grp.template_name}</div>
                    <div className="text-[11px] text-[var(--text-tertiary)]">
                      {grp.board_name} · {grp.year_label}
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)]">
                    {grp.exams.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {grp.exams.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => onOpenExam?.(ex.id)}
                      className="w-full text-left px-2.5 py-2 rounded-xl bg-[var(--surface-2)]/70 hover:bg-[var(--surface-2)] flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{ex.name}</div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">{ex.date}</div>
                      </div>
                      <span className="text-[11px] font-mono-tabular font-semibold shrink-0">
                        {ex.percent !== null ? `${Math.round(ex.percent)}%` : ex.status === 'done' ? 'Concluída' : 'Em aberto'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Share structure modal (structure only, zero grades/essays/attachments) */}
      <SpringModal
        open={Boolean(shareTpl)}
        onClose={() => setShareTpl(null)}
        ariaLabel="Compartilhar estrutura do modelo"
        zIndexClass="z-[95]"
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-5 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold">Compartilhar estrutura</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Apenas a estrutura de seções, regras e redação é exportada — sem notas, tentativas, redações ou anexos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShareTpl(null)}
            aria-label="Fechar"
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {shareCompactCode && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-secondary)]">Código compacto</span>
              <button
                type="button"
                onClick={() => handleCopyShare('code')}
                className="text-[var(--accent)] font-semibold inline-flex items-center gap-1"
              >
                {copied === 'code' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copied === 'code' ? 'Copiado!' : 'Copiar código'}
              </button>
            </div>
            <input
              readOnly
              value={shareCompactCode}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full h-9 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-[11px] font-mono-tabular text-[var(--text-secondary)]"
            />
          </div>
        )}
        <pre className="max-h-40 overflow-auto rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-3 text-[11px] font-mono-tabular text-[var(--text-secondary)]">
          {shareJsonText}
        </pre>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => handleCopyShare('json')}
            className="h-9 px-3.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center gap-1.5"
          >
            {copied === 'json' ? <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'json' ? 'Copiado!' : 'Copiar JSON'}
          </button>
          <button
            type="button"
            onClick={handleDownloadShare}
            className="h-9 px-4 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar arquivo
          </button>
        </div>
      </SpringModal>

      <React.Suspense fallback={null}>
        {importOpen && (
          <CustomExamShareImportModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            onImported={(tpl) => {
              onImported?.(tpl);
            }}
          />
        )}
        {editalOpen && (
          <CustomEditalImporterModal
            open={editalOpen}
            onClose={() => setEditalOpen(false)}
            onReviewInCreator={(draft) => {
              if (onReviewEditalDraft) {
                onReviewEditalDraft(draft);
              } else {
                onStartFromPreset({
                  id: 'edital_import',
                  title: draft.name || 'Modelo do edital',
                  subtitle: '',
                  badge: 'Edital',
                  color: draft.color,
                  icon: 'landmark',
                  board_name: draft.board_name,
                  blueprint: () => draft.blueprint,
                });
              }
            }}
          />
        )}
      </React.Suspense>
    </div>
  );
}
export default CustomExamGallery;
