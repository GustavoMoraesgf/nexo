import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import AdmZip from 'adm-zip';
import { initAuthDatabase, initDatabase } from './server/db/schema.ts';
import { ensureInitialData } from './server/db/seed.ts';
import { createApiRouter } from './server/routes/api.ts';
import { createCloudSync } from './server/services/cloudSync.ts';

const COMPRESSIBLE_CONTENT_TYPE = /^(text\/|application\/(?:javascript|json|xml|xhtml\+xml|manifest\+json|wasm)|image\/svg\+xml)/i;

function createCompressionMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    if (req.method === 'HEAD' || req.path === '/api/offline-bundle' || req.path.endsWith('/stream')) {
      return next();
    }
    const accept = String(req.headers['accept-encoding'] || '');
    const encoding: 'br' | 'gzip' | null = accept.includes('br')
      ? 'br'
      : accept.includes('gzip')
        ? 'gzip'
        : null;
    if (!encoding) return next();

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const origWriteHead = res.writeHead.bind(res);
    const chunks: Buffer[] = [];
    let decided = false;
    let compressing = false;

    const shouldCompress = () => {
      if (res.headersSent) return false;
      if (res.getHeader('Content-Encoding')) return false;
      if (req.path.includes('/files/')) return false;
      const ct = String(res.getHeader('Content-Type') || '');
      if (!ct || ct.includes('text/event-stream')) return false;
      return COMPRESSIBLE_CONTENT_TYPE.test(ct);
    };

    res.writeHead = ((statusCode: number, ...args: unknown[]) => {
      const maybeHeaders = args.length === 2 ? args[1] : typeof args[0] === 'object' ? args[0] : undefined;
      if (maybeHeaders && typeof maybeHeaders === 'object') {
        for (const [k, v] of Object.entries(maybeHeaders as Record<string, string | number | string[]>)) {
          if (v !== undefined) res.setHeader(k, v);
        }
      }
      return origWriteHead(statusCode, ...(args.length === 2 && typeof args[0] === 'string' ? [args[0]] : []));
    }) as typeof res.writeHead;

    res.write = ((chunk: unknown, encOrCb?: BufferEncoding | ((error: Error | null | undefined) => void), cb?: (error: Error | null | undefined) => void) => {
      if (!decided) {
        decided = true;
        compressing = shouldCompress();
        if (compressing) {
          res.append('Vary', 'Accept-Encoding');
        }
      }
      if (!compressing) {
        return origWrite(chunk as never, encOrCb as never, cb as never);
      }
      if (chunk !== undefined && chunk !== null) {
        const enc = typeof encOrCb === 'string' ? encOrCb : 'utf8';
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), enc));
      }
      const doneCb = typeof encOrCb === 'function' ? encOrCb : cb;
      if (doneCb) doneCb(null);
      return true;
    }) as typeof res.write;

    res.end = ((chunk?: unknown, encOrCb?: BufferEncoding | (() => void), cb?: () => void) => {
      if (!decided) {
        decided = true;
        compressing = shouldCompress();
        if (compressing) {
          res.append('Vary', 'Accept-Encoding');
        }
      }
      const doneCb = typeof encOrCb === 'function' ? encOrCb : cb;
      if (!compressing) {
        return origEnd(chunk as never, encOrCb as never, cb as never);
      }
      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        const enc = typeof encOrCb === 'string' ? encOrCb : 'utf8';
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), enc));
      }
      const raw = Buffer.concat(chunks);
      if (raw.byteLength < 1024 || res.statusCode === 204 || res.statusCode === 304) {
        return origEnd(raw, doneCb);
      }

      const handleCompressed = (err: Error | null, compressed: Buffer) => {
        if (err || compressed.byteLength >= raw.byteLength) {
          return origEnd(raw, doneCb);
        }
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Content-Length', String(compressed.byteLength));
        res.removeHeader('ETag');
        return origEnd(compressed, doneCb);
      };

      if (encoding === 'br') {
        zlib.brotliCompress(
          raw,
          { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } },
          handleCompressed
        );
      } else {
        zlib.gzip(raw, { level: 6 }, handleCompressed);
      }
      return res;
    }) as typeof res.end;

    next();
  };
}

function setStaticCacheHeaders(res: express.Response, filePath: string) {
  const normalized = filePath.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  if (
    base === 'index.html' ||
    base === 'sw.js' ||
    base === 'registerSW.js' ||
    base === 'manifest.webmanifest' ||
    /^workbox-[a-z0-9]+\.js$/i.test(base)
  ) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    return;
  }
  if (normalized.includes('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }
  if (normalized.includes('/studicons/')) {
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
}

function addDirToZip(zip: AdmZip, rootDir: string, zipPrefix: string, excludeSubpaths: string[] = []) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(rootDir, entry.name);
    const rel = path.posix.join(zipPrefix, entry.name);
    if (excludeSubpaths.some((ex) => rel.includes(ex))) {
      continue;
    }
    if (entry.isDirectory()) {
      addDirToZip(zip, full, rel, excludeSubpaths);
    } else if (entry.isFile()) {
      const folderInZip = path.posix.dirname(rel);
      zip.addLocalFile(full, folderInZip === '.' ? '' : folderInZip);
    }
  }
}

async function startServer() {
  const cloudSync = createCloudSync(process.env.ENEM_DATA_DIR || path.join(process.cwd(), 'data'));
  await cloudSync.restore();

  const { db, paths } = initDatabase();
  ensureInitialData(db, paths.defaultBackupDir);
  const authDb = initAuthDatabase(paths);

  const app = express();
  app.set('trust proxy', 1);
  app.use(createCompressionMiddleware());
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.get('/api/offline-bundle', async (_req, res) => {
    try {
      const rootDir = process.cwd();
      const distDir = path.resolve(rootDir, 'dist');
      if (!fs.existsSync(path.join(distDir, 'index.html'))) {
        const { build } = await import('vite');
        await build();
      }

      const zip = new AdmZip();
      addDirToZip(zip, distDir, 'local-app', ['local-app/assets/aistudio']);

      for (const file of ['iniciar.bat', 'local-server.ps1', 'LEIA-ME.txt']) {
        const fp = path.join(rootDir, file);
        if (fs.existsSync(fp)) {
          zip.addLocalFile(fp, '');
        }
      }

      const buf = zip.toBuffer();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="ENEM-Hub-Offline-Windows.zip"');
      res.setHeader('Content-Length', String(buf.byteLength));
      res.send(buf);
    } catch (err) {
      console.error('Erro ao gerar pacote offline:', err);
      res.status(500).json({ error: { code: 'BUNDLE_ERROR', message: 'Falha ao montar o pacote offline.' } });
    }
  });

  const apiRouter = createApiRouter(db, paths, authDb);
  app.use('/api', apiRouter);

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(
      express.static(distDir, {
        etag: true,
        setHeaders: setStaticCacheHeaders,
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      plugins: disableHmr
        ? [
            {
              name: 'disable-hmr-client-ws',
              enforce: 'post',
              transform(code, id) {
                const cleanId = id.split('?')[0].replace(/\\/g, '/');
                if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
                  return {
                    code: code
                      .replace(
                        'console.debug("[vite] connecting...");',
                        'console.debug("[vite] HMR disabled.");',
                      )
                      .replace(
                        /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                        'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });',
                      ),
                    map: null,
                  };
                }
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : true,
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ENEM Hub rodando em http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      if (!iface) continue;
      for (const info of iface) {
        if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
          console.log(`Acesso no celular (mesmo Wi-Fi): http://${info.address}:${PORT}`);
        }
      }
    }
    console.log(`Dados salvos em: ${paths.dataDir}`);
    console.log(`Backups salvos em: ${paths.defaultBackupDir}`);
    cloudSync.start();
  });

  const shutdown = () => {
    console.log('\nEncerrando ENEM Hub com segurança...');
    server.close(async () => {
      (apiRouter as { closeWorkspaces?: () => void }).closeWorkspaces?.();
      try {
        authDb.close();
      } catch {
        // ignore
      }
      db.close();
      try {
        await cloudSync.flush();
      } catch (err) {
        console.error('Falha ao enviar backup final para a nuvem:', err);
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Erro ao iniciar ENEM Hub:', err);
  process.exit(1);
});
