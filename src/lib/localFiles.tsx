import React, { useEffect, useState } from 'react';
import { dispatchLocalBinary, getBackendEngine } from './api';

export function useApiBinaryUrl(apiPath: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!apiPath) {
      setUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;

    (async () => {
      const engine = await getBackendEngine();
      if (!active) return;
      if (engine === 'node') {
        setUrl(apiPath);
        return;
      }
      const bin = await dispatchLocalBinary(apiPath);
      if (!active) return;
      if (!bin) {
        setUrl(null);
        return;
      }
      const blob = new Blob([bin.data.slice().buffer], { type: bin.mime });
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    })();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [apiPath]);

  return url;
}

export async function downloadApiBinary(apiPath: string, fallbackFilename = 'arquivo') {
  const engine = await getBackendEngine();
  if (engine === 'node') {
    const a = document.createElement('a');
    a.href = apiPath;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  const bin = await dispatchLocalBinary(apiPath);
  if (!bin) return;
  const blob = new Blob([bin.data.slice().buffer], { type: bin.mime });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = bin.filename || fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
}

export async function downloadOfflineWindowsBundle(): Promise<void> {
  const res = await fetch('/api/offline-bundle', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Não foi possível gerar o pacote offline.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Nexo-Offline-Windows.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ApiFileImage({
  apiPath,
  alt,
  className,
  style,
}: {
  apiPath: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const src = useApiBinaryUrl(apiPath);
  if (!src) {
    return <div className={className} style={style} aria-label={alt} />;
  }
  return <img src={src} alt={alt} className={className} style={style} />;
}

export function ApiFileIframe({
  apiPath,
  title,
  className,
}: {
  apiPath: string;
  title: string;
  className?: string;
}) {
  const src = useApiBinaryUrl(apiPath);
  if (!src) {
    return <div className={className} aria-label={title} />;
  }
  return <iframe title={title} src={src} className={className} />;
}

export function ApiFileAnchor({
  apiPath,
  download,
  downloadFilename,
  className,
  title,
  children,
}: {
  apiPath: string;
  download?: boolean;
  downloadFilename?: string;
  className?: string;
  title?: string;
  children: React.ReactNode;
}) {
  const src = useApiBinaryUrl(download ? null : apiPath);

  if (download) {
    return (
      <button
        type="button"
        onClick={() => void downloadApiBinary(apiPath, downloadFilename)}
        className={className}
        title={title}
      >
        {children}
      </button>
    );
  }

  return (
    <a
      href={src ?? apiPath}
      target="_blank"
      rel="noreferrer"
      className={className}
      title={title}
    >
      {children}
    </a>
  );
}
