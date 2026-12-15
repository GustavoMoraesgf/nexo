import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Timer,
  CheckSquare,
  Calendar,
  CalendarRange,
  FileText,
  ClipboardCheck,
  GraduationCap,
  AlertCircle,
  RotateCw,
  Target,
  BookMarked,
  HardDrive,
  Trash2,
  Settings,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash,
  RotateCcw,
  Pencil,
  X,
  BarChart3,
  TrendingUp,
  BookOpen,
  Quote,
  Library,
  Award,
  PieChart,
  Hourglass,
  Compass,
  BrainCircuit,
  Layers,
  HelpCircle,
  Sparkles,
  Flame,
} from 'lucide-react';
import {
  ALL_APP_ROUTES_META,
  DEFAULT_QUICK_DOCK,
  MAX_QUICK_DOCK_ITEMS,
  normalizeDockOrientation,
  normalizeQuickDock,
} from '../shared/rules';
import type { DockOrientation, QuickDockItem } from '../shared/types';
import { useAppStore } from '../stores/useAppStore';
import { SegmentedPills, SpringModal } from './MotionPrimitives';

export const DOCK_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Timer,
  CheckSquare,
  Calendar,
  CalendarRange,
  FileText,
  ClipboardCheck,
  GraduationCap,
  AlertCircle,
  RotateCw,
  Target,
  BookMarked,
  HardDrive,
  Trash2,
  Settings,
  BarChart3,
  TrendingUp,
  BookOpen,
  Quote,
  Library,
  Award,
  PieChart,
  Hourglass,
  Compass,
  BrainCircuit,
  Layers,
  HelpCircle,
  Sparkles,
  Flame,
};

export function DockCustomizerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, updateSettings, pushToast } = useAppStore();
  const [items, setItems] = useState<QuickDockItem[]>(() => normalizeQuickDock(settings.quickDockItems));
  const [dockOrientation, setDockOrientation] = useState<DockOrientation>(() =>
    normalizeDockOrientation(settings.dockOrientation)
  );
  const [topBarOrientation, setTopBarOrientation] = useState<DockOrientation>(() =>
    normalizeDockOrientation(settings.topBarOrientation)
  );
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setItems(normalizeQuickDock(settings.quickDockItems));
      setDockOrientation(normalizeDockOrientation(settings.dockOrientation));
      setTopBarOrientation(normalizeDockOrientation(settings.topBarOrientation));
    }
  }, [open, settings.quickDockItems, settings.dockOrientation, settings.topBarOrientation]);

  const isAtLimit = items.length >= MAX_QUICK_DOCK_ITEMS;

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setItems(next);
  };

  const removeItem = (index: number) => {
    if (items.length <= 1) {
      pushToast({ message: 'A barra precisa manter pelo menos 1 atalho.', tone: 'warning' });
      return;
    }
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const addRoute = (meta: (typeof ALL_APP_ROUTES_META)[number]) => {
    if (items.length >= MAX_QUICK_DOCK_ITEMS) {
      pushToast({
        message: `Limite máximo de ${MAX_QUICK_DOCK_ITEMS} abas atingido para caber no espaço da barra.`,
        tone: 'warning',
      });
      return;
    }
    const newItem: QuickDockItem = {
      id: `${meta.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      path: meta.path,
      label: meta.label,
      iconKey: meta.iconKey,
    };
    setItems((prev) => [...prev.slice(0, MAX_QUICK_DOCK_ITEMS - 1), newItem]);
  };

  const updateLabel = (id: string, label: string) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, label } : it)));
  };

  const handleSave = async () => {
    const cleaned = items.slice(0, MAX_QUICK_DOCK_ITEMS).map((it) => ({
      ...it,
      label: it.label.trim() || ALL_APP_ROUTES_META.find((r) => r.path === it.path)?.label || 'Atalho',
    }));
    await updateSettings({ quickDockItems: cleaned, dockOrientation, topBarOrientation });
    pushToast({ message: 'Barras de navegação atualizadas!', tone: 'success' });
    onClose();
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Editar barra de acesso rápido"
      zIndexClass="z-[82]"
      backdropClassName="liquid-backdrop"
      panelClassName="w-full max-w-2xl rounded-[26px] liquid-modal p-5 sm:p-6 space-y-5 max-h-[90vh] overflow-y-auto"
    >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-display font-bold">Personalizar Barras de Navegação</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Escolha entre horizontal ou vertical em cada barra e organize de 1 até {MAX_QUICK_DOCK_ITEMS} atalhos proporcionais.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar editor da barra"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Orientations for both floating Liquid Glass bars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold">Barra de acesso rápido (tarefas)</div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                {dockOrientation === 'vertical' ? 'Lateral esquerda' : 'Inferior centralizada'}
              </div>
            </div>
            <div className="inline-flex rounded-full bg-[var(--surface-1)] p-1 border border-[var(--border-hairline)]">
              <SegmentedPills
                groupId="modal-dock-orientation"
                value={dockOrientation}
                onChange={(v) => setDockOrientation(v as DockOrientation)}
                buttonClassName="px-3 py-1 text-[11px] font-medium"
                options={[
                  { value: 'horizontal', label: 'Horizontal' },
                  { value: 'vertical', label: 'Vertical' },
                ]}
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3 space-y-2">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold">Barra superior (atalhos)</div>
              <div className="text-[11px] text-[var(--text-tertiary)]">
                {topBarOrientation === 'vertical' ? 'Lateral direita' : 'Topo direito'}
              </div>
            </div>
            <div className="inline-flex rounded-full bg-[var(--surface-1)] p-1 border border-[var(--border-hairline)]">
              <SegmentedPills
                groupId="modal-topbar-orientation"
                value={topBarOrientation}
                onChange={(v) => setTopBarOrientation(v as DockOrientation)}
                buttonClassName="px-3 py-1 text-[11px] font-medium"
                options={[
                  { value: 'horizontal', label: 'Horizontal' },
                  { value: 'vertical', label: 'Vertical' },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Active Dock Items */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Atalhos ativos na barra ({items.length}/{MAX_QUICK_DOCK_ITEMS})
            </span>
            <button
              type="button"
              onClick={() => setItems([...DEFAULT_QUICK_DOCK])}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Restaurar padrão
            </button>
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {items.map((item, idx) => {
              const Icon = DOCK_ICON_MAP[item.iconKey] ?? LayoutDashboard;
              const isEditing = editingId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[var(--surface-2)]/70"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    {isEditing ? (
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) => updateLabel(item.id, e.target.value)}
                        onBlur={() => setEditingId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setEditingId(null);
                        }}
                        autoFocus
                        className="px-2 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--accent)] text-xs w-40"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingId(item.id)}
                        title="Clique para renomear"
                        className="text-sm font-medium truncate hover:text-[var(--accent)] text-left inline-flex items-center gap-1.5 group"
                      >
                        <span className="truncate">{item.label}</span>
                        <Pencil className="w-3 h-3 opacity-40 group-hover:opacity-100 shrink-0" />
                      </button>
                    )}
                    <span className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">{item.path}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Mover ${item.label} para cima`}
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, -1)}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface-3)] disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Mover ${item.label} para baixo`}
                      disabled={idx === items.length - 1}
                      onClick={() => moveItem(idx, 1)}
                      className="p-1.5 rounded-lg hover:bg-[var(--surface-3)] disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remover ${item.label}`}
                      onClick={() => removeItem(idx)}
                      className="p-1.5 rounded-lg hover:text-[var(--semantic-error)]"
                    >
                      <Trash className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Available Modules to Add */}
        <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Adicionar módulos à barra</span>
            {isAtLimit && (
              <span className="text-[11px] font-medium text-[var(--semantic-warning)]">
                Limite de {MAX_QUICK_DOCK_ITEMS} abas atingido — remova uma para trocar
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ALL_APP_ROUTES_META.map((meta) => {
              const Icon = DOCK_ICON_MAP[meta.iconKey] ?? LayoutDashboard;
              const count = items.filter((i) => i.path === meta.path).length;
              return (
                <button
                  key={meta.id}
                  type="button"
                  disabled={isAtLimit}
                  onClick={() => addRoute(meta)}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[var(--surface-2)]/65 hover:bg-[var(--surface-2)] border border-transparent hover:border-[var(--accent)]/50 text-left transition-colors disabled:opacity-45 disabled:pointer-events-none"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span className="text-xs font-medium truncate">{meta.label}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--accent)] shrink-0">
                    {count > 0 && <span className="font-mono-tabular">({count})</span>}
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full bg-[var(--surface-2)] text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
          >
            Salvar barra rápida
          </button>
        </div>
    </SpringModal>
  );
}
