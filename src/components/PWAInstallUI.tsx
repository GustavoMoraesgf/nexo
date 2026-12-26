import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Smartphone,
  Download,
  Copy,
  Check,
  Share,
  WifiOff,
  X,
  Wifi,
  Laptop,
} from 'lucide-react';
import { api, getBackendEngine } from '../lib/api';
import { downloadOfflineWindowsBundle } from '../lib/localFiles';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { SpringModal } from './MotionPrimitives';
import { LiquidSelect } from './LiquidSelect';
import { IOS_SHEET_SPRING } from './motionConfig';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-indicator"
          initial={{ opacity: 0, y: 16, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 14, scale: 0.94 }}
          transition={IOS_SHEET_SPRING}
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-4 z-50 flex items-center gap-2 rounded-full bg-[var(--semantic-warning)] px-3.5 py-2 text-xs font-semibold text-[#1A0E05] shadow-md"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Sem conexão — exibindo dados em cache</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface NetworkInfo {
  port: number;
  localUrls: string[];
}

export function PWAInstallModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [netInfo, setNetInfo] = useState<NetworkInfo | null>(null);
  const [selectedUrl, setSelectedUrl] = useState('');
  const [qrSvg, setQrSvg] = useState('');
  const [copied, setCopied] = useState(false);
  const [backendEngine, setBackendEngine] = useState<'node' | 'local-browser'>('node');
  const [downloadingBundle, setDownloadingBundle] = useState(false);

  useEffect(() => {
    if (!open) return;
    getBackendEngine().then(setBackendEngine).catch(() => {});
    const origin = window.location.origin;
    const isLocalhost = /localhost|127\.0\.0\.1/.test(window.location.hostname);

    api
      .get<NetworkInfo>('/network-info')
      .then((info) => {
        setNetInfo(info);
        if (isLocalhost && info.localUrls.length > 0) {
          setSelectedUrl(info.localUrls[0]);
        } else {
          setSelectedUrl(origin);
        }
      })
      .catch(() => {
        setSelectedUrl(origin);
      });
  }, [open]);

  useEffect(() => {
    if (!open || !selectedUrl) return;
    let cancelled = false;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toString(selectedUrl, {
          type: 'svg',
          margin: 1,
          width: 176,
          color: { dark: '#1B1B1D', light: '#FFFFFF' },
        })
      )
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {
        if (!cancelled) setQrSvg('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedUrl]);

  const isLocalhost = /localhost|127\.0\.0\.1/.test(window.location.hostname);
  const candidateUrls = Array.from(
    new Set([
      ...(isLocalhost ? [] : [window.location.origin]),
      ...(netInfo?.localUrls ?? []),
      ...(isLocalhost ? [window.location.origin] : []),
    ])
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard fallback ignored
    }
  };

  return (
    <SpringModal
      open={open}
      onClose={onClose}
      ariaLabel="Instalar Nexo no celular"
      zIndexClass="z-[82]"
      backdropClassName="liquid-backdrop"
      panelClassName="w-full max-w-lg rounded-[24px] liquid-modal overflow-hidden flex flex-col max-h-[90vh]"
    >
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-display font-bold">Usar e Instalar no Celular</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Funciona como aplicativo na tela inicial (Android e iPhone)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar janela de instalação"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Direct 1-click install when browser triggers beforeinstallprompt */}
          {isInstallable && !isInstalled && (
            <div className="rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent)]/40 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[var(--accent)]">Pronto para instalar neste aparelho</div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Adicione o Nexo como aplicativo com abertura em tela cheia.
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) onClose();
                }}
                className="px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Instalar agora
              </button>
            </div>
          )}

          {/* QR Code & Mobile URL */}
          <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex flex-col sm:flex-row items-center gap-4">
            {qrSvg && (
              <div
                role="img"
                aria-label="QR Code para abrir no celular"
                className="w-36 h-36 rounded-xl bg-white p-2 shrink-0 flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
                dangerouslySetInnerHTML={{ __html: qrSvg }}
              />
            )}
            <div className="flex-1 min-w-0 space-y-2.5 w-full">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Wifi className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>
                  {isLocalhost
                    ? 'Abra no celular conectado ao mesmo Wi-Fi:'
                    : 'Escaneie com a câmera do celular ou copie o link:'}
                </span>
              </div>

              {candidateUrls.length > 1 ? (
                <LiquidSelect
                  ariaLabel="Selecionar endereço de rede"
                  value={selectedUrl}
                  onChange={setSelectedUrl}
                  options={candidateUrls.map((u) => ({ value: u, label: u }))}
                  className="w-full text-xs font-mono bg-[var(--surface-1)]"
                />
              ) : (
                <div className="px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-mono break-all">
                  {selectedUrl}
                </div>
              )}

              <button
                type="button"
                onClick={handleCopy}
                className="px-3.5 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-hairline)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--surface-3)]"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Link copiado!' : 'Copiar endereço'}
              </button>
            </div>
          </div>

          {/* Step-by-step Android & iOS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div
              className={`rounded-2xl p-4 border space-y-1.5 ${
                !isIOS
                  ? 'bg-[var(--surface-2)] border-[var(--accent)]/40'
                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
              }`}
            >
              <div className="font-semibold text-sm">Android (Chrome)</div>
              <ol className="list-decimal list-inside space-y-1 text-[var(--text-secondary)]">
                <li>Abra o link acima no Chrome do celular.</li>
                <li>
                  Toque em <strong className="text-[var(--text-primary)]">Instalar app</strong> no banner ou no menu{' '}
                  <strong className="text-[var(--text-primary)]">⋮</strong>.
                </li>
                <li>
                  Selecione <strong className="text-[var(--text-primary)]">Adicionar à tela inicial</strong>.
                </li>
              </ol>
            </div>

            <div
              className={`rounded-2xl p-4 border space-y-1.5 ${
                isIOS
                  ? 'bg-[var(--surface-2)] border-[var(--accent)]/40'
                  : 'bg-[var(--surface-2)] border-[var(--border-hairline)]'
              }`}
            >
              <div className="font-semibold text-sm">iPhone / iPad (Safari)</div>
              <ol className="list-decimal list-inside space-y-1 text-[var(--text-secondary)]">
                <li>Abra o link acima no navegador Safari.</li>
                <li>
                  Toque no botão{' '}
                  <Share className="w-3 h-3 inline align-text-bottom text-[var(--accent)] mx-0.5" />{' '}
                  <strong className="text-[var(--text-primary)]">Compartilhar</strong>.
                </li>
                <li>
                  Role e toque em <strong className="text-[var(--text-primary)]">Adicionar à Tela de Início</strong>.
                </li>
              </ol>
            </div>
          </div>
          {/* Offline Windows Package (Zero Node.js) */}
          <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border-hairline)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <Laptop className="w-4 h-4 text-[var(--accent)] mt-0.5 shrink-0" />
              <div className="text-xs">
                <div className="font-semibold text-[var(--text-primary)]">
                  Rodar no PC offline (sem Node.js)
                </div>
                <div className="text-[var(--text-secondary)]">
                  {backendEngine === 'local-browser'
                    ? 'Você já está executando em modo 100% local no navegador.'
                    : 'Baixe o pacote pronto, extraia e dê 2 cliques em iniciar.bat.'}
                </div>
              </div>
            </div>
            {backendEngine === 'node' && (
              <button
                type="button"
                disabled={downloadingBundle}
                onClick={async () => {
                  setDownloadingBundle(true);
                  try {
                    await downloadOfflineWindowsBundle();
                  } finally {
                    setDownloadingBundle(false);
                  }
                }}
                className="px-3.5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingBundle ? 'Preparando ZIP...' : 'Baixar para Windows (.zip)'}
              </button>
            )}
          </div>
        </div>
    </SpringModal>
  );
}

export function PWAInstallButton({
  compact = false,
  onOpenModal,
}: {
  compact?: boolean;
  onOpenModal: () => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  // Hide promotional install button when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable && !isIOS) {
      const ok = await install();
      if (!ok) onOpenModal();
      return;
    }
    onOpenModal();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Instalar aplicativo no celular ou desktop"
      title={isInstallable ? 'Instalar App' : 'Instalar no celular / offline'}
      className={
        compact
          ? 'flex items-center gap-1.5 p-2 rounded-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)]/60 transition-colors whitespace-nowrap'
          : 'w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold hover:opacity-90 whitespace-nowrap'
      }
    >
      {isInstallable ? <Download className="w-4 h-4 shrink-0" /> : <Smartphone className="w-4 h-4 shrink-0" />}
      {!compact && <span>{isInstallable ? 'Instalar App' : 'No celular'}</span>}
    </button>
  );
}
