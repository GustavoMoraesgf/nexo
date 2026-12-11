import React, { useEffect, useState } from 'react';
import {
  HardDrive,
  Download,
  ShieldCheck,
  RotateCcw,
  Trash2,
  FolderOpen,
  FolderCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  clearStoredBackupDirectory,
  formatSanitizedSubpath,
  getStoredBackupDirectory,
  isDirectoryPickerSupported,
  isInEmbeddedFrame,
  isSaveFilePickerSupported,
  pickLocalBackupDirectory,
  saveBackupToUserDestination,
} from '../lib/backupDestination';
import { BackupRestoreSection } from '../components/BackupRestoreSection';
import { useAppStore } from '../stores/useAppStore';
import type { BackupRecord, BackupStatus } from '../shared/types';

const KIND_LABELS: Record<string, string> = {
  manual: 'Manual',
  auto: 'Automático',
  smart: 'Inteligente',
  pre_action: 'Segurança (pré-ação)',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTimeBR(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function BackupPage() {
  const { backupStatus, refreshBackupStatus, pushToast, bumpData, dataVersion, refreshMeta, playSound } = useAppStore();

  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [customName, setCustomName] = useState('');
  const [includeUploads, setIncludeUploads] = useState(true);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [verifyResults, setVerifyResults] = useState<Record<number, { ok: boolean; message: string }>>({});
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [externalBackupToPreview, setExternalBackupToPreview] = useState<{
    backupId: number;
    filename: string;
    key: number;
  } | null>(null);

  // Local computer folder destination states
  const [dirHandleName, setDirHandleName] = useState<string | null>(null);
  const [dirPermission, setDirPermission] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [localSubpath, setLocalSubpath] = useState('');
  const [serverSubpath, setServerSubpath] = useState('');
  const [autoDownloadLocal, setAutoDownloadLocal] = useState(true);
  const [askWhereToSave, setAskWhereToSave] = useState(true);
  const [savingDestination, setSavingDestination] = useState(false);
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);

  const dirPickerAvailable = isDirectoryPickerSupported();
  const savePickerAvailable = isSaveFilePickerSupported();
  const inEmbeddedFrame = isInEmbeddedFrame();

  const syncStoredHandle = async () => {
    const info = await getStoredBackupDirectory();
    setDirHandleName(info.name);
    setDirPermission(info.permission);
  };

  const loadBackups = async () => {
    setLoading(true);
    try {
      const list = await api.get<BackupRecord[]>('/backups');
      setBackups(list);
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      setUndoAvailable(list.some((b) => b.kind === 'pre_action' && b.created_at >= sevenDaysAgo));
    } catch {
      pushToast({ message: 'Erro ao carregar histórico de backups.', tone: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBackups();
    refreshBackupStatus();
    syncStoredHandle();
  }, [dataVersion]);

  useEffect(() => {
    if (!backupStatus) return;
    setLocalSubpath(backupStatus.localSubpath ?? '');
    setServerSubpath(backupStatus.backupSubpath ?? '');
    if (typeof backupStatus.autoDownloadLocal === 'boolean') {
      setAutoDownloadLocal(backupStatus.autoDownloadLocal);
    }
  }, [backupStatus?.backupSubpath, backupStatus?.localSubpath, backupStatus?.autoDownloadLocal]);

  const handleChooseComputerFolder = async () => {
    setPickerNotice(null);
    const res = await pickLocalBackupDirectory();
    if (!res.ok) {
      if (res.cancelled) return;
      setPickerNotice(res.message);
      pushToast({ message: res.message, tone: 'info' });
      return;
    }
    setDirHandleName(res.name);
    setDirPermission('granted');
    try {
      await api.patch<BackupStatus>('/backups/destination', {
        localFolderName: res.name,
        autoDownloadLocal: true,
      });
      setAutoDownloadLocal(true);
      await refreshBackupStatus();
    } catch {
      // Keep local handle active even if setting sync fails
    }
    pushToast({
      message: `Pasta "${res.name}" definida para salvar os backups localmente!`,
      tone: 'success',
    });
  };

  const handleClearComputerFolder = async () => {
    await clearStoredBackupDirectory();
    setDirHandleName(null);
    setDirPermission('unknown');
    setPickerNotice(null);
    try {
      await api.patch<BackupStatus>('/backups/destination', { localFolderName: null });
      await refreshBackupStatus();
    } catch {
      // ignore
    }
    pushToast({ message: 'Pasta fixa removida. Downloads voltaram para o padrão do navegador.', tone: 'info' });
  };

  const handleSaveDestinationPaths = async (e?: React.FormEvent, resetServerSubpath = false) => {
    e?.preventDefault();
    setSavingDestination(true);
    try {
      const nextServerSub = resetServerSubpath ? '' : formatSanitizedSubpath(serverSubpath);
      const nextLocalSub = formatSanitizedSubpath(localSubpath);
      const updated = await api.patch<BackupStatus>('/backups/destination', {
        serverSubpath: nextServerSub,
        localSubpath: nextLocalSub,
        autoDownloadLocal,
      });
      setServerSubpath(updated.backupSubpath ?? '');
      setLocalSubpath(updated.localSubpath ?? '');
      await refreshBackupStatus();
      pushToast({
        message: resetServerSubpath
          ? 'Caminho do sistema restaurado para a pasta padrão.'
          : 'Caminho de destino dos backups atualizado!',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não foi possível salvar o caminho.',
        tone: 'error',
      });
    } finally {
      setSavingDestination(false);
    }
  };

  const handleToggleAutoDownload = async (checked: boolean) => {
    setAutoDownloadLocal(checked);
    try {
      await api.patch<BackupStatus>('/backups/destination', { autoDownloadLocal: checked });
      await refreshBackupStatus();
    } catch {
      // ignore
    }
  };

  const handleCreateBackup = async (triggerDownload = false) => {
    setCreating(true);
    try {
      const created = await api.post<BackupRecord>('/backups', {
        name: customName.trim() || undefined,
        includeUploads,
        kind: 'manual',
      });
      setCustomName('');
      playSound('backup_done');

      const shouldDownloadLocally = triggerDownload || (autoDownloadLocal && Boolean(dirHandleName));
      if (shouldDownloadLocally) {
        try {
          const dl = await saveBackupToUserDestination(`/api/backups/${created.id}/download`, created.filename, {
            subpath: localSubpath,
            askWhereToSave: triggerDownload && !dirHandleName && askWhereToSave,
            preferDirectFolder: Boolean(dirHandleName),
          });
          await syncStoredHandle();
          pushToast({
            message: `Backup "${created.filename}" salvo em ${dl.destinationLabel}!`,
            tone: 'success',
          });
        } catch (dlErr) {
          pushToast({
            message:
              dlErr instanceof Error && dlErr.message === 'Download cancelado.'
                ? `Backup "${created.filename}" criado no sistema (download cancelado).`
                : `Backup "${created.filename}" criado no sistema, mas não foi gravado na pasta do navegador.`,
            tone: 'info',
          });
        }
      } else {
        pushToast({
          message: `Backup "${created.filename}" salvo em ${backupStatus?.backupDir || 'Backups ENEM'}.`,
          tone: 'success',
        });
      }

      await loadBackups();
      await refreshBackupStatus();
      bumpData();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Falha ao gerar backup.',
        tone: 'error',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadBackup = async (b: BackupRecord) => {
    setDownloadingId(b.id);
    try {
      const dl = await saveBackupToUserDestination(`/api/backups/${b.id}/download`, b.filename, {
        subpath: localSubpath,
        askWhereToSave: !dirHandleName && askWhereToSave,
        preferDirectFolder: Boolean(dirHandleName),
      });
      await syncStoredHandle();
      pushToast({
        message: `"${b.filename}" salvo em ${dl.destinationLabel}.`,
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao baixar backup.';
      if (msg !== 'Download cancelado.') {
        pushToast({ message: msg, tone: 'error' });
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const handleVerify = async (id: number) => {
    setVerifyingId(id);
    try {
      const res = await api.post<{ ok: boolean; message: string }>(`/backups/${id}/verify`);
      setVerifyResults((prev) => ({ ...prev, [id]: res }));
      pushToast({ message: res.message, tone: res.ok ? 'success' : 'error' });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Falha na verificação.';
      setVerifyResults((prev) => ({ ...prev, [id]: { ok: false, message: msg } }));
      pushToast({ message: msg, tone: 'error' });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDeleteBackup = async (b: BackupRecord) => {
    try {
      await api.del(`/backups/${b.id}`);
      pushToast({ message: `Backup "${b.filename}" removido.`, tone: 'info' });
      await loadBackups();
    } catch {
      pushToast({ message: 'Não foi possível excluir o backup.', tone: 'error' });
    }
  };

  const handlePreviewExisting = (b: BackupRecord) => {
    setExternalBackupToPreview({ backupId: b.id, filename: b.filename, key: Date.now() });
  };

  const handleUndoRestore = async () => {
    try {
      await api.post('/backups/restore/undo');
      pushToast({ message: 'Restauração desfeita com sucesso.', tone: 'success' });
      await refreshMeta();
      await loadBackups();
      await refreshBackupStatus();
      bumpData();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Não há backup pré-restauração recente para desfazer.',
        tone: 'error',
      });
    }
  };

  const statusTone =
    backupStatus?.level === 'overdue'
      ? 'text-[var(--semantic-error)] border-[var(--semantic-error)]/40'
      : backupStatus?.level === 'warning'
        ? 'text-[var(--semantic-warning)] border-[var(--semantic-warning)]/40'
        : 'text-[var(--semantic-success)] border-[var(--semantic-success)]/40';

  const statusHeadline =
    backupStatus?.reason === 'never'
      ? 'Nenhum backup realizado ainda'
      : backupStatus?.level === 'overdue'
        ? 'Backup semanal atrasado'
        : backupStatus?.reason === 'volume'
          ? 'Muitas alterações recentes sem backup'
          : backupStatus?.level === 'warning'
            ? 'Backup semanal recomendado'
            : 'Backups em dia';

  const cleanLocalSubPreview = formatSanitizedSubpath(localSubpath);
  const effectiveLocalLabel = dirHandleName
    ? cleanLocalSubPreview
      ? `${dirHandleName}/${cleanLocalSubPreview}`
      : dirHandleName
    : askWhereToSave && savePickerAvailable && !inEmbeddedFrame
      ? 'Escolher pasta na hora de salvar'
      : 'Pasta padrão de Downloads do navegador';

  return (
    <div className="space-y-6">
      {/* Top Status + Create Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Status Card */}
        <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <HardDrive className="w-4 h-4" />
                </div>
                <h2 className="text-base font-display font-semibold whitespace-nowrap">Saúde dos Backups</h2>
              </div>
              <span className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap shrink-0 ${statusTone}`}>
                {statusHeadline}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">Proteção local contra perda de dados</p>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl bg-[var(--surface-2)] p-3">
              <div className="text-[11px] text-[var(--text-tertiary)]">Último backup</div>
              <div className="text-sm font-semibold tabular-nums mt-0.5">
                {backupStatus?.lastBackupAt ? formatDateTimeBR(backupStatus.lastBackupAt) : 'Nunca'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3">
              <div className="text-[11px] text-[var(--text-tertiary)]">Alterações desde então</div>
              <div className="text-sm font-semibold tabular-nums mt-0.5">
                {backupStatus?.changesSince ?? 0} / {backupStatus?.volumeThreshold ?? 30}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2 text-xs">
            <div className="flex items-start gap-2.5">
              {dirHandleName ? (
                <FolderCheck className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
              ) : (
                <FolderOpen className="w-4 h-4 text-[var(--text-secondary)] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-[var(--text-tertiary)]">Pasta de download no computador</div>
                <div className="font-mono text-[11px] break-all text-[var(--text-primary)] mt-0.5">
                  {effectiveLocalLabel}
                </div>
                {dirHandleName && dirPermission === 'prompt' && (
                  <div className="text-[11px] text-[var(--semantic-warning)] mt-0.5">
                    Permissão será solicitada no próximo download.
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-start gap-2.5 pt-1">
              <HardDrive className="w-4 h-4 text-[var(--text-tertiary)] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-[var(--text-tertiary)]">Armazenamento interno do app</div>
                <div className="font-mono text-[11px] break-all text-[var(--text-secondary)] mt-0.5">
                  {backupStatus?.backupDir || 'Backups ENEM'}
                </div>
              </div>
            </div>
          </div>

          {undoAvailable && (
            <button
              type="button"
              onClick={handleUndoRestore}
              className="w-full py-2.5 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Desfazer última restauração (7 dias)
            </button>
          )}
        </div>

        {/* Create Backup + Destination Path Card */}
        <div className="lg:col-span-2 rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-5">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-display font-semibold">Gerar Novo Backup (.enembackup)</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Compacta todo o banco SQLite, histórico de ações, notas, ofensiva de questões e anexos com verificação SHA-256.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="backup-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Nome opcional do arquivo
                </label>
                <input
                  id="backup-name"
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Ex.: Pré-simulado SAS Abril"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex items-end">
                <label className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={includeUploads}
                    onChange={(e) => setIncludeUploads(e.target.checked)}
                    className="accent-[var(--accent)] w-4 h-4"
                  />
                  <span>Incluir imagens e PDFs de redações/simulados</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreateBackup(false)}
                className="px-4 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
              >
                <HardDrive className="w-4 h-4" />
                {creating ? 'Gerando backup...' : 'Fazer backup agora'}
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreateBackup(true)}
                className="px-4 py-2.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-semibold flex items-center gap-2 hover:bg-[var(--surface-3)] disabled:opacity-50"
              >
                <Download className="w-4 h-4" /> Gerar e baixar na pasta
              </button>
            </div>
          </div>

          {/* Local Destination / Folder Picker Configuration */}
          <form
            onSubmit={(e) => handleSaveDestinationPaths(e, false)}
            className="pt-4 border-t border-[var(--border-hairline)] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Destino local do backup no seu computador</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Escolha uma pasta do seu computador para salvar os arquivos diretamente ao baixar ou gerar backups.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleChooseComputerFolder}
                  className="px-3.5 py-2 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center gap-1.5 hover:opacity-90"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  {dirHandleName ? 'Trocar pasta' : 'Escolher pasta no PC'}
                </button>
                {dirHandleName && (
                  <button
                    type="button"
                    onClick={handleClearComputerFolder}
                    aria-label="Remover pasta escolhida"
                    className="p-2 rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--semantic-error)] hover:bg-[var(--surface-2)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {pickerNotice && (
              <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                {pickerNotice}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="local-subpath" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Subpasta dentro da pasta escolhida (opcional)
                </label>
                <input
                  id="local-subpath"
                  type="text"
                  value={localSubpath}
                  onChange={(e) => setLocalSubpath(e.target.value)}
                  placeholder="Ex.: ENEM 2026/Mensais"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label htmlFor="server-subpath" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Subpasta interna no servidor/sistema (opcional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="server-subpath"
                    type="text"
                    value={serverSubpath}
                    onChange={(e) => setServerSubpath(e.target.value)}
                    placeholder="Ex.: 2026/Simulados"
                    className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] text-xs font-mono focus:outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    disabled={savingDestination}
                    className="px-3.5 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-hairline)] hover:bg-[var(--surface-3)] text-xs font-semibold shrink-0"
                  >
                    {savingDestination ? '...' : 'Salvar'}
                  </button>
                  {backupStatus?.backupSubpath && (
                    <button
                      type="button"
                      disabled={savingDestination}
                      onClick={() => handleSaveDestinationPaths(undefined, true)}
                      className="px-3 py-2 rounded-xl border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                    >
                      Padrão
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--text-secondary)]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoDownloadLocal}
                  onChange={(e) => handleToggleAutoDownload(e.target.checked)}
                  className="accent-[var(--accent)] w-4 h-4"
                />
                <span>Baixar automaticamente para a pasta do PC ao clicar em &quot;Fazer backup agora&quot;</span>
              </label>

              {!dirHandleName && savePickerAvailable && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={askWhereToSave}
                    onChange={(e) => setAskWhereToSave(e.target.checked)}
                    className="accent-[var(--accent)] w-4 h-4"
                  />
                  <span>Perguntar onde salvar a cada download (&quot;Salvar como&quot;)</span>
                </label>
              )}

              {!dirPickerAvailable && (
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Dica: use Chrome ou Edge em guia direta para gravar automaticamente em uma pasta fixa do computador.
                </span>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Import & Restore Dropzone */}
      <BackupRestoreSection externalBackup={externalBackupToPreview} onRestored={loadBackups} />

      {/* Backup History List */}
      <div className="rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-display font-semibold">Histórico de Backups Locais ({backups.length})</h2>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-[var(--text-tertiary)]">Carregando histórico...</div>
        ) : backups.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
            Nenhum backup gerado ainda. Clique em <strong>Fazer backup agora</strong> acima para criar sua primeira cópia.
          </div>
        ) : (
          <div className="space-y-2.5">
            {backups.map((b) => {
              const vr = verifyResults[b.id];
              return (
                <div
                  key={b.id}
                  className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold truncate">{b.filename}</span>
                      <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                        · {KIND_LABELS[b.kind] || b.kind}
                      </span>
                      <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
                        · {formatBytes(b.size)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="flex items-center gap-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5" /> {formatDateTimeBR(b.created_at)}
                      </span>
                      <span>
                        Última ação: <strong className="text-[var(--text-primary)] font-medium">{b.manifest.last_action || '—'}</strong>
                      </span>
                    </div>

                    <div className="text-[11px] text-[var(--text-tertiary)] flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                      <span>{b.manifest.counts?.study_sessions ?? 0} sessões</span>
                      <span>{b.manifest.counts?.essays ?? 0} redações</span>
                      <span>{b.manifest.counts?.exams ?? 0} simulados</span>
                      <span>{b.manifest.counts?.tasks ?? 0} tarefas</span>
                      <span>{b.manifest.counts?.files ?? 0} anexos</span>
                    </div>

                    {vr && (
                      <div
                        className={`text-xs flex items-center gap-1.5 pt-1 ${
                          vr.ok ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-error)]'
                        }`}
                      >
                        {vr.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                        {vr.message}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleVerify(b.id)}
                      disabled={verifyingId === b.id}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 hover:bg-[var(--surface-3)]"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {verifyingId === b.id ? 'Verificando...' : 'Verificar'}
                    </button>
                    <button
                      type="button"
                      disabled={downloadingId === b.id}
                      onClick={() => handleDownloadBackup(b)}
                      className="px-3 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 hover:bg-[var(--surface-3)] disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {downloadingId === b.id ? 'Salvando...' : 'Baixar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePreviewExisting(b)}
                      className="px-3 py-1.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center gap-1.5 hover:opacity-90"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                    </button>
                    <button
                      type="button"
                      aria-label={`Excluir backup ${b.filename}`}
                      onClick={() => handleDeleteBackup(b)}
                      className="p-1.5 rounded-full text-[var(--text-tertiary)] hover:text-[var(--semantic-error)] hover:bg-[var(--surface-3)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
