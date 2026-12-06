import React, { useEffect, useRef, useState } from 'react';
import { Upload, FileArchive, ChevronDown, ChevronUp, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import type { BackupManifest } from '../shared/types';

export interface BackupPreviewData {
  manifest: BackupManifest;
  currentCounts: Record<string, number>;
  diff: Record<string, { backup: number; current: number; delta: number }>;
}

const COUNT_LABELS: Record<string, string> = {
  subjects: 'Matérias',
  study_sessions: 'Sessões de estudo',
  tasks: 'Tarefas To-Do',
  events: 'Eventos',
  books: 'Livros',
  essay_graders: 'Corretores',
  essays: 'Redações',
  exam_sessions: 'Sessões de simulados',
  exams: 'Simulados',
  errors: 'Caderno de erros',
  goals: 'Metas',
  library_items: 'Biblioteca',
  files: 'Anexos (PDF/IMG)',
};

const KIND_LABELS: Record<string, string> = {
  manual: 'Manual',
  auto: 'Automático',
  smart: 'Inteligente',
  pre_action: 'Segurança (pré-ação)',
};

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

interface BackupRestoreSectionProps {
  externalBackup?: { backupId: number; filename: string; key: number } | null;
  title?: string;
  subtitle?: string;
  glass?: boolean;
  onRestored?: () => void;
}

export function BackupRestoreSection({
  externalBackup = null,
  title = 'Importar e Restaurar Backup',
  subtitle = 'Envie um arquivo .enembackup anterior para revisar os dados e escolher entre mesclar ou substituir.',
  glass = false,
  onRestored,
}: BackupRestoreSectionProps) {
  const { pushToast, refreshMeta, refreshBackupStatus, bumpData, playSound } = useAppStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<BackupPreviewData | null>(null);
  const [previewSource, setPreviewSource] = useState<
    { type: 'file'; file: File } | { type: 'id'; backupId: number; filename: string } | null
  >(null);
  const [actionsExpanded, setActionsExpanded] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [confirmText, setConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);

  const handlePreviewFile = async (file: File) => {
    setPreviewLoading(true);
    setConfirmText('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<BackupPreviewData>('/backups/import/preview', fd);
      setPreview(res);
      setPreviewSource({ type: 'file', file });
      setActionsExpanded(false);
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Arquivo de backup inválido ou corrompido.',
        tone: 'error',
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (!externalBackup) return;
    let active = true;
    setPreviewLoading(true);
    setConfirmText('');
    api
      .post<BackupPreviewData>('/backups/import/preview', { backupId: externalBackup.backupId })
      .then((res) => {
        if (!active) return;
        setPreview(res);
        setPreviewSource({ type: 'id', backupId: externalBackup.backupId, filename: externalBackup.filename });
        setActionsExpanded(false);
      })
      .catch((err) => {
        if (!active) return;
        pushToast({
          message: err instanceof ApiError ? err.message : 'Erro ao ler o backup selecionado.',
          tone: 'error',
        });
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [externalBackup, pushToast]);

  const handleCommitRestore = async () => {
    if (!previewSource || confirmText.trim().toUpperCase() !== 'RESTAURAR') return;
    setRestoring(true);
    try {
      if (previewSource.type === 'file') {
        const fd = new FormData();
        fd.append('file', previewSource.file);
        fd.append('mode', restoreMode);
        fd.append('confirmText', confirmText.trim());
        await api.upload('/backups/import/commit', fd);
      } else {
        await api.post('/backups/import/commit', {
          backupId: previewSource.backupId,
          mode: restoreMode,
          confirmText: confirmText.trim(),
        });
      }
      playSound('backup_done');
      pushToast({
        message: 'Backup restaurado com sucesso! Um ponto de segurança prévio foi salvo.',
        tone: 'success',
      });
      setPreview(null);
      setPreviewSource(null);
      setConfirmText('');
      await refreshMeta();
      await refreshBackupStatus();
      bumpData();
      onRestored?.();
    } catch (err) {
      pushToast({
        message: err instanceof ApiError ? err.message : 'Falha ao restaurar o backup.',
        tone: 'error',
      });
    } finally {
      setRestoring(false);
    }
  };

  const surfaceClass = glass
    ? 'rounded-[20px] liquid-glass p-5 space-y-4'
    : 'rounded-[20px] bg-[var(--surface-1)] border border-[var(--border-hairline)] p-5 space-y-4';

  return (
    <div className={surfaceClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-display font-semibold">{title}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handlePreviewFile(f);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`rounded-2xl border-2 border-dashed p-6 text-center cursor-pointer transition-colors ${
          dragActive
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-[var(--border-hairline)] bg-[var(--surface-2)]/60 hover:border-[var(--text-tertiary)]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".enembackup,.zip"
          aria-label="Selecionar arquivo de backup para restaurar"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handlePreviewFile(f);
            e.target.value = '';
          }}
        />
        <Upload className="w-6 h-6 mx-auto text-[var(--accent)] mb-2" />
        <p className="text-sm font-medium">
          {previewLoading
            ? 'Analisando integridade do arquivo...'
            : 'Arraste o arquivo .enembackup aqui ou clique para selecionar'}
        </p>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Nenhuma alteração é feita antes da sua confirmação na prévia.
        </p>
      </div>

      {preview && previewSource && (
        <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-5 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <FileArchive className="w-5 h-5 text-[var(--accent)] shrink-0" />
              <div>
                <h3 className="text-sm font-display font-semibold">
                  Prévia da Restauração — {previewSource.type === 'file' ? previewSource.file.name : previewSource.filename}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Criado em {formatDateTimeBR(preview.manifest.created_at)} · Origem:{' '}
                  {KIND_LABELS[preview.manifest.kind] || preview.manifest.kind} · Esquema v{preview.manifest.schema_version}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Fechar prévia"
              onClick={() => {
                setPreview(null);
                setPreviewSource(null);
              }}
              className="p-1.5 rounded-lg hover:bg-[var(--surface-3)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-[var(--accent)]">
                Última ação registrada neste backup
              </span>
              <span className="text-[11px] text-[var(--text-tertiary)]">
                Período: {formatDateTimeBR(preview.manifest.period.first_record_at)} até{' '}
                {formatDateTimeBR(preview.manifest.period.last_record_at)}
              </span>
            </div>
            <p className="text-sm font-medium">{preview.manifest.last_action || 'Sem registro de ação anterior'}</p>

            {preview.manifest.recent_actions.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setActionsExpanded((v) => !v)}
                  className="text-xs text-[var(--accent)] font-medium flex items-center gap-1 mt-1"
                >
                  {actionsExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {actionsExpanded
                    ? 'Ocultar últimas ações'
                    : `Ver últimas ${preview.manifest.recent_actions.length} ações incluídas`}
                </button>
                {actionsExpanded && (
                  <ul className="mt-2 space-y-1 max-h-48 overflow-y-auto border-t border-[var(--border-hairline)] pt-2 text-xs">
                    {preview.manifest.recent_actions.map((act, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-3 py-0.5">
                        <span className="text-[var(--text-primary)] truncate">{act.summary}</span>
                        <span className="text-[var(--text-tertiary)] tabular-nums shrink-0">
                          {formatDateTimeBR(act.ts)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div>
            <h4 className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
              Comparação: Este backup × Dados atuais no sistema
            </h4>
            <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)]">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-tertiary)]">
                    <th className="text-left py-2 px-3 font-medium">Módulo</th>
                    <th className="text-right py-2 px-3 font-medium">No backup</th>
                    <th className="text-right py-2 px-3 font-medium">Atual</th>
                    <th className="text-right py-2 px-3 font-medium">Diferença</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(COUNT_LABELS).map(([key, label]) => {
                    const d = preview.diff[key];
                    if (!d) return null;
                    return (
                      <tr key={key} className="border-b border-[var(--border-hairline)] last:border-0">
                        <td className="py-2 px-3 font-medium">{label}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{d.backup}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[var(--text-secondary)]">{d.current}</td>
                        <td
                          className={`py-2 px-3 text-right tabular-nums font-semibold ${
                            d.delta > 0
                              ? 'text-[var(--semantic-success)]'
                              : d.delta < 0
                                ? 'text-[var(--semantic-warning)]'
                                : 'text-[var(--text-tertiary)]'
                          }`}
                        >
                          {d.delta > 0 ? `+${d.delta}` : d.delta}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label
              className={`rounded-xl p-3.5 border cursor-pointer flex items-start gap-2.5 ${
                restoreMode === 'replace'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-hairline)] bg-[var(--surface-1)]'
              }`}
            >
              <input
                type="radio"
                name="restoreMode"
                checked={restoreMode === 'replace'}
                onChange={() => setRestoreMode('replace')}
                className="mt-1 accent-[var(--accent)]"
              />
              <div>
                <div className="text-xs font-semibold">Substituir tudo (recomendado)</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Restaura o estado exato daquele backup. Um backup de segurança automático é salvo antes.
                </div>
              </div>
            </label>

            <label
              className={`rounded-xl p-3.5 border cursor-pointer flex items-start gap-2.5 ${
                restoreMode === 'merge'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-hairline)] bg-[var(--surface-1)]'
              }`}
            >
              <input
                type="radio"
                name="restoreMode"
                checked={restoreMode === 'merge'}
                onChange={() => setRestoreMode('merge')}
                className="mt-1 accent-[var(--accent)]"
              />
              <div>
                <div className="text-xs font-semibold">Mesclar com dados atuais</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Mantém registros recentes e importa os itens ausentes ou mais novos do backup.
                </div>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Digite <strong className="text-[var(--text-primary)]">RESTAURAR</strong> para confirmar
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="RESTAURAR"
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-sm font-mono uppercase focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <button
              type="button"
              disabled={restoring || confirmText.trim().toUpperCase() !== 'RESTAURAR'}
              onClick={handleCommitRestore}
              className="px-5 py-2.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40"
            >
              {restoring ? 'Restaurando...' : 'Confirmar restauração'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
