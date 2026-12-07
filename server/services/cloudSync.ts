import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * Sincroniza a pasta "data" (bancos SQLite, perfis e anexos) com um bucket
 * S3-compatível (Backblaze B2). Serve para hospedagens com disco temporário,
 * como o plano gratuito do Render.
 *
 * Só fica ativo se as variáveis B2_ENDPOINT, B2_BUCKET, B2_KEY_ID e
 * B2_APP_KEY estiverem definidas. Sem elas, não faz nada (uso local normal).
 */

const OBJECT_KEY = 'nexo-data/data-snapshot.zip';
const SKIP_TOP_LEVEL_DIRS = new Set(['logs']);
const SKIP_SUFFIXES = ['-wal', '-shm', '-journal', '.tmp'];

export interface CloudSync {
  enabled: boolean;
  restore(): Promise<void>;
  start(): void;
  flush(): Promise<void>;
}

function log(msg: string, extra?: unknown) {
  if (extra !== undefined) console.log(`[Nexo/nuvem] ${msg}`, extra);
  else console.log(`[Nexo/nuvem] ${msg}`);
}

function listDataFiles(dataDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (depth === 0 && entry.isDirectory() && SKIP_TOP_LEVEL_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        if (SKIP_SUFFIXES.some((s) => entry.name.endsWith(s))) continue;
        out.push(full);
      }
    }
  };
  walk(dataDir, 0);
  return out.sort();
}

function fingerprint(dataDir: string, files: string[]): string {
  const hash = crypto.createHash('sha1');
  for (const f of files) {
    const st = fs.statSync(f);
    hash.update(`${path.relative(dataDir, f)}:${st.size}:${Math.floor(st.mtimeMs)}\n`);
  }
  return hash.digest('hex');
}

function regionFromEndpoint(endpoint: string): string {
  const m = endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  return m?.[1] ?? process.env.B2_REGION ?? 'us-east-005';
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'NoSuchKey' || e?.Code === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function createCloudSync(dataDir: string): CloudSync {
  const endpointRaw = process.env.B2_ENDPOINT?.trim();
  const bucket = process.env.B2_BUCKET?.trim();
  const keyId = process.env.B2_KEY_ID?.trim();
  const appKey = process.env.B2_APP_KEY?.trim();

  if (!endpointRaw || !bucket || !keyId || !appKey) {
    return {
      enabled: false,
      async restore() {},
      start() {},
      async flush() {},
    };
  }

  const endpoint = /^https?:\/\//i.test(endpointRaw) ? endpointRaw : `https://${endpointRaw}`;
  const client = new S3Client({
    region: regionFromEndpoint(endpoint),
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: keyId, secretAccessKey: appKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  const intervalMs = Math.max(30_000, Number(process.env.B2_SYNC_INTERVAL_MS) || 120_000);

  // Se a restauração falhar por um erro real (rede, chave errada), NÃO enviamos
  // nada, para nunca sobrescrever um backup bom com um banco vazio.
  let uploadsAllowed = true;
  let lastFingerprint: string | null = null;
  let busy: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function downloadSnapshot(): Promise<Buffer | null> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: OBJECT_KEY }));
        const bytes = await res.Body!.transformToByteArray();
        return Buffer.from(bytes);
      } catch (err) {
        if (isNotFound(err)) return null;
        lastErr = err;
        log(`Falha ao baixar backup (tentativa ${attempt}/3)`, (err as Error)?.message);
        await sleep(1500 * attempt);
      }
    }
    throw lastErr;
  }

  async function restore() {
    const hasLocalData =
      fs.existsSync(path.join(dataDir, 'enem.db')) || fs.existsSync(path.join(dataDir, 'auth.db'));
    if (hasLocalData) {
      log('Já existem dados locais; restauração ignorada.');
      return;
    }
    try {
      const buf = await downloadSnapshot();
      if (!buf) {
        log('Nenhum backup na nuvem ainda. Começando do zero.');
        return;
      }
      fs.mkdirSync(dataDir, { recursive: true });
      new AdmZip(buf).extractAllTo(dataDir, true);
      log(`Backup restaurado da nuvem (${Math.round(buf.length / 1024)} KB).`);
    } catch (err) {
      uploadsAllowed = false;
      console.error(
        '[Nexo/nuvem] ERRO ao restaurar backup. Envios para a nuvem DESATIVADOS nesta execução para proteger seu backup:',
        (err as Error)?.message,
      );
    }
  }

  async function uploadIfChanged() {
    if (!uploadsAllowed) return;
    const files = listDataFiles(dataDir);
    if (files.length === 0) return;
    const fp = fingerprint(dataDir, files);
    if (fp === lastFingerprint) return;

    const zip = new AdmZip();
    for (const f of files) {
      const rel = path.relative(dataDir, f);
      const folder = path.dirname(rel);
      zip.addLocalFile(f, folder === '.' ? '' : folder.split(path.sep).join('/'));
    }
    const body = zip.toBuffer();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: OBJECT_KEY,
        Body: body,
        ContentType: 'application/zip',
      }),
    );
    lastFingerprint = fp;
    log(`Backup enviado para a nuvem (${Math.round(body.length / 1024)} KB, ${files.length} arquivos).`);
  }

  function runUpload(): Promise<void> {
    if (busy) return busy;
    busy = uploadIfChanged()
      .catch((err) => {
        console.error('[Nexo/nuvem] Falha ao enviar backup (tentará de novo):', (err as Error)?.message);
      })
      .finally(() => {
        busy = null;
      });
    return busy;
  }

  return {
    enabled: true,
    restore,
    start() {
      if (timer) return;
      if (!uploadsAllowed) {
        log('Sincronização DESATIVADA nesta execução (a restauração falhou).');
        return;
      }
      log(`Sincronização ativa a cada ${Math.round(intervalMs / 1000)}s (bucket: ${bucket}).`);
      void runUpload();
      timer = setInterval(() => void runUpload(), intervalMs);
      timer.unref();
    },
    async flush() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (busy) await busy;
      await runUpload();
    },
  };
}
