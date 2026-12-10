import React, { useState } from 'react';
import { Calendar, Check, Globe, Hourglass, Pencil, Pin, Plus, Trash2, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { SUBJECT_COLOR_PALETTE, formatDateBR } from '../shared/rules';
import type { CountdownPresetRecord } from '../shared/types';
import { LiquidDatePicker } from './LiquidDatePicker';
import { SpringModal } from './MotionPrimitives';

interface CountdownPresetsManagerProps {
  compact?: boolean;
}

export function CountdownPresetsManager({ compact = false }: CountdownPresetsManagerProps) {
  const { currentUser, countdownPresets, refreshMeta, bumpData, pushToast } = useAppStore();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<CountdownPresetRecord | null>(null);
  const [label, setLabel] = useState('');
  const [title, setTitle] = useState('');
  const [defaultDate, setDefaultDate] = useState('');
  const [useManualDate, setUseManualDate] = useState(false);
  const [color, setColor] = useState('#FF7A1F');
  const [pinnedDefault, setPinnedDefault] = useState(true);
  const [applyToAllUsers, setApplyToAllUsers] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CountdownPresetRecord | null>(null);
  const [syncDelete, setSyncDelete] = useState(true);
  const [deleting, setDeleting] = useState(false);

  if (currentUser?.role !== 'admin') {
    return null;
  }

  const openCreate = () => {
    setEditingPreset(null);
    setLabel('');
    setTitle('');
    setDefaultDate('');
    setUseManualDate(false);
    setColor('#FF7A1F');
    setPinnedDefault(true);
    setApplyToAllUsers(true);
    setEditorOpen(true);
  };

  const openEdit = (preset: CountdownPresetRecord) => {
    setEditingPreset(preset);
    setLabel(preset.label);
    setTitle(preset.title);
    setDefaultDate(preset.default_date ?? '');
    setUseManualDate(!preset.default_date);
    setColor(preset.color || '#FF7A1F');
    setPinnedDefault(Number(preset.pinned_default) === 1);
    setApplyToAllUsers(true);
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    const cleanTitle = (title.trim() || cleanLabel).trim();
    if (!cleanLabel || !cleanTitle) {
      pushToast({ message: 'Informe o nome do prefixo e o título do evento.', tone: 'warning' });
      return;
    }
    const finalDate = useManualDate || !defaultDate.trim() ? null : defaultDate.trim();
    if (!useManualDate && defaultDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(defaultDate.trim())) {
      pushToast({ message: 'Informe uma data válida no formato AAAA-MM-DD.', tone: 'warning' });
      return;
    }

    setSaving(true);
    try {
      let updatedCount = 0;
      if (editingPreset) {
        const res = await api.patch<{ updatedWorkspaces?: number }>(
          `/admin/countdown-presets/${editingPreset.id}`,
          {
            label: cleanLabel,
            title: cleanTitle,
            defaultDate: finalDate,
            color,
            pinnedDefault,
            applyToAllUsers,
            addIfMissing: true,
          }
        );
        updatedCount = Number(res?.updatedWorkspaces ?? 0);
      } else {
        const res = await api.post<{ updatedWorkspaces?: number }>('/admin/countdown-presets', {
          label: cleanLabel,
          title: cleanTitle,
          defaultDate: finalDate,
          color,
          pinnedDefault,
          applyToAllUsers,
        });
        updatedCount = Number(res?.updatedWorkspaces ?? 0);
      }
      await refreshMeta();
      bumpData();
      setEditorOpen(false);
      pushToast({
        message: editingPreset
          ? applyToAllUsers
            ? `Prefixo atualizado! Sincronizado em ${updatedCount} ${updatedCount === 1 ? 'perfil' : 'perfis'}.`
            : 'Prefixo atualizado!'
          : applyToAllUsers && finalDate
            ? `Novo prefixo criado e adicionado em ${updatedCount} ${updatedCount === 1 ? 'perfil' : 'perfis'}!`
            : 'Novo prefixo criado!',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : (err as Error).message,
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.del<{ updatedWorkspaces?: number }>(
        `/admin/countdown-presets/${deleteTarget.id}?syncDelete=${syncDelete ? 'true' : 'false'}`
      );
      const updatedCount = Number(res?.updatedWorkspaces ?? 0);
      await refreshMeta();
      bumpData();
      setDeleteTarget(null);
      pushToast({
        message: syncDelete
          ? `"${deleteTarget.label}" removido dos prefixos e de ${updatedCount} ${updatedCount === 1 ? 'perfil' : 'perfis'}.`
          : `"${deleteTarget.label}" removido da lista de prefixos.`,
        tone: 'info',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : (err as Error).message,
        tone: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-bold flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>Prefixos & Provas Globais da Contagem Regressiva</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Edite, adicione ou remova ENEM, UNIRV, UFG, FUVEST ou novos simulados. As alterações atualizam todos os perfis automaticamente.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Adicionar prefixo / simulado</span>
        </button>
      </div>

      {countdownPresets.length === 0 ? (
        <div className="rounded-[20px] liquid-glass p-8 text-center space-y-3 border border-[var(--border-hairline)]">
          <Hourglass className="w-7 h-7 text-[var(--accent)] mx-auto opacity-80" />
          <div className="text-sm font-display font-semibold">Nenhum prefixo global ativo</div>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Adicione provas oficiais ou simulados manuais para disponibilizar como atalho e sincronizar com os estudantes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {countdownPresets.map((preset) => (
            <div
              key={preset.id}
              className="rounded-[18px] bg-[var(--surface-2)]/70 border border-[var(--border-hairline)] p-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: preset.color || '#FF7A1F' }}
                  />
                  <span className="text-sm font-display font-semibold truncate">{preset.label}</span>
                  {Number(preset.pinned_default) === 1 && (
                    <span title="Fixado por padrão" className="inline-flex items-center shrink-0">
                      <Pin className="w-3 h-3 text-[var(--accent)]" />
                    </span>
                  )}
                </div>
                <div className="text-xs text-[var(--text-secondary)] truncate">{preset.title}</div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-tertiary)] font-mono-tabular">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {preset.default_date ? formatDateBR(preset.default_date) : 'Data manual'}
                  </span>
                  {Number(preset.sync_to_users) === 1 && (
                    <span className="text-[var(--semantic-success)] font-sans font-medium">· Sincronizado globalmente</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(preset)}
                  aria-label={`Editar prefixo ${preset.label}`}
                  className="p-2 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-1)] transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSyncDelete(true);
                    setDeleteTarget(preset);
                  }}
                  aria-label={`Remover prefixo ${preset.label}`}
                  className="p-2 rounded-full text-[var(--text-secondary)] hover:text-[var(--semantic-error)] hover:bg-[var(--surface-1)] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Global Preset Modal */}
      <SpringModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        ariaLabel={editingPreset ? 'Editar prefixo global' : 'Novo prefixo global'}
        zIndexClass="z-[90]"
        panelClassName="w-full max-w-lg rounded-[24px] liquid-modal p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-display font-bold">
              {editingPreset ? `Editar · ${editingPreset.label}` : 'Novo prefixo / simulado global'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Defina o nome, data e cor. Pode propagar na hora para todos os perfis do site.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => setEditorOpen(false)}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Nome do prefixo (botão rápido)
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={label}
                onChange={(e) => {
                  const val = e.target.value;
                  setLabel(val);
                  if (!editingPreset && (!title || title === label)) {
                    setTitle(val);
                  }
                }}
                placeholder="Ex: ENEM — 1º dia, Simulado SAS..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Título exibido na contagem
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Prova UNIRV Medicina"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--text-secondary)]">Data padrão da prova</label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useManualDate}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setUseManualDate(checked);
                    if (checked) setDefaultDate('');
                  }}
                  className="accent-[var(--accent)] w-3.5 h-3.5"
                />
                <span>Sem data fixa (usuário preenche)</span>
              </label>
            </div>

            {!useManualDate && (
              <LiquidDatePicker
                ariaLabel="Data padrão do prefixo"
                value={defaultDate}
                onChange={(iso) => setDefaultDate(iso)}
                className="w-full"
              />
            )}
          </div>

          <div>
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Cor de identificação</span>
            <div className="flex flex-wrap items-center gap-2">
              {SUBJECT_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Cor ${hex}`}
                  onClick={() => setColor(hex)}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                    color === hex
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)] scale-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: hex }}
                >
                  {color === hex && <Check className="w-3 h-3 text-white" />}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={pinnedDefault}
                onChange={(e) => setPinnedDefault(e.target.checked)}
                className="accent-[var(--accent)] w-4 h-4"
              />
              <span>Fixar em destaque no widget por padrão</span>
            </label>

            <label className="flex items-start gap-2 text-xs text-[var(--text-primary)] cursor-pointer select-none rounded-xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] px-3 py-2.5">
              <input
                type="checkbox"
                checked={applyToAllUsers}
                onChange={(e) => setApplyToAllUsers(e.target.checked)}
                className="accent-[var(--accent)] w-4 h-4 mt-0.5 shrink-0"
              />
              <span>
                <strong>Atualizar e aplicar agora para todos os perfis</strong> (atualiza eventos já adicionados e inclui nos novos perfis quando houver data definida)
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium hover:bg-[var(--surface-2)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold hover:opacity-95 disabled:opacity-60"
            >
              {saving ? 'Salvando...' : editingPreset ? 'Salvar e atualizar' : 'Criar prefixo'}
            </button>
          </div>
        </form>
      </SpringModal>

      {/* Delete Confirmation Modal */}
      <SpringModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        ariaLabel="Confirmar remoção do prefixo"
        zIndexClass="z-[95]"
        panelClassName="w-full max-w-md rounded-[24px] liquid-modal p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-display font-bold text-[var(--semantic-error)]">Remover prefixo global</h3>
          <button
            type="button"
            aria-label="Fechar"
            onClick={() => {
              if (!deleting) setDeleteTarget(null);
            }}
            className="p-1.5 rounded-full hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          Deseja remover <strong>{deleteTarget?.label}</strong> dos prefixos globais do site?
        </p>

        <label className="flex items-start gap-2 text-xs text-[var(--text-primary)] cursor-pointer select-none rounded-xl bg-[var(--surface-2)]/75 border border-[var(--border-hairline)] px-3 py-2.5">
          <input
            type="checkbox"
            checked={syncDelete}
            onChange={(e) => setSyncDelete(e.target.checked)}
            className="accent-[var(--semantic-error)] w-4 h-4 mt-0.5 shrink-0"
          />
          <span>Remover também das contagens já adicionadas em todos os perfis do site</span>
        </label>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-full border border-[var(--border-hairline)] text-xs font-medium"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleConfirmDelete()}
            className="px-4 py-2 rounded-full bg-[var(--semantic-error)] text-white text-xs font-semibold disabled:opacity-50"
          >
            {deleting ? 'Removendo...' : 'Confirmar remoção'}
          </button>
        </div>
      </SpringModal>
    </div>
  );
}
