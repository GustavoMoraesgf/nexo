import React, { useState } from 'react';
import { HardDriveDownload, ShieldAlert, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../stores/useAppStore';
import { SpringModal } from './MotionPrimitives';

export function BackupReminderModal() {
  const { showBackupModal, setShowBackupModal, backupStatus, refreshBackupStatus, pushToast, bumpData } = useAppStore();
  const [busy, setBusy] = useState(false);

  const isOpen = Boolean(showBackupModal && backupStatus);

  const handleBackupNow = async () => {
    if (!backupStatus) return;
    setBusy(true);
    try {
      const res = await api.post<{ filename: string }>('/backups', { kind: 'auto', includeUploads: true });
      pushToast({ message: `Backup "${res.filename}" salvo em ${backupStatus.backupDir}`, tone: 'success' });
      setShowBackupModal(false);
      await refreshBackupStatus();
      bumpData();
    } catch (err) {
      pushToast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const snooze = (days: number) => {
    localStorage.setItem('enemhub_backup_snooze_until', String(Date.now() + days * 24 * 60 * 60 * 1000));
    setShowBackupModal(false);
  };

  return (
    <SpringModal
      open={isOpen}
      onClose={() => setShowBackupModal(false)}
      ariaLabel="Lembrete de backup"
      zIndexClass="z-[84]"
      panelClassName="w-full max-w-md rounded-[22px] liquid-modal p-6 space-y-4"
    >
      {backupStatus && (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold">Hora de fazer um backup de prevenção</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {backupStatus.daysSinceLast !== null
                    ? `Último backup há ${backupStatus.daysSinceLast} dia(s) · ${backupStatus.changesSince} alterações pendentes`
                    : `Nenhum backup criado ainda · ${backupStatus.changesSince} registros no sistema`}
                </p>
              </div>
            </div>
          <button type="button" aria-label="Fechar lembrete" onClick={() => setShowBackupModal(false)} className="p-1 text-[var(--text-tertiary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[var(--text-secondary)]">
          O arquivo <span className="font-mono text-xs text-[var(--text-primary)]">.enembackup</span> será salvo automaticamente na pasta{' '}
          <span className="font-medium text-[var(--text-primary)]">Backups ENEM</span> do seu computador com todos os seus estudos, redações, simulados e anexos.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button type="button" onClick={() => snooze(7)} className="px-3 py-2 text-xs rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-2)]">
            Ignorar esta semana
          </button>
          <button type="button" onClick={() => snooze(1)} className="px-3.5 py-2 text-xs rounded-full border border-[var(--border-hairline)] hover:bg-[var(--surface-2)]">
            Lembrar amanhã
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleBackupNow}
            className="px-4 py-2 text-xs font-semibold rounded-full bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 flex items-center gap-1.5"
          >
            <HardDriveDownload className="w-4 h-4" />
            {busy ? 'Salvando...' : 'Fazer backup agora'}
          </button>
        </div>
        </>
      )}
    </SpringModal>
  );
}
