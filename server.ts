import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import compression from 'compression';
import { initAuthDatabase, initDatabase } from './server/db/schema.ts';
import { ensureInitialData } from './server/db/seed.ts';
import { createApiRouter } from './server/routes/api.ts';
import { createCloudSync } from './server/services/cloudSync.ts';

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
  app.use(compression());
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
        setHeaders(res, filePath) {
          const p = filePath.replace(/\\/g, '/');
          if (/\/(index\.html|sw\.js|registerSW\.js|manifest\.webmanifest|workbox-[^/]+\.js)$/.test(p)) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (/\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css|woff2?|wasm|png|svg|jpg|webp)$/.test(p)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (p.includes('/studicons/')) {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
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
