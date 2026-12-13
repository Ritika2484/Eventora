import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FullConfig } from '@playwright/test';
import { getE2eDatabaseUrl } from './database-url.js';

export default async function startServers(config: FullConfig) {
  const databaseUrl = getE2eDatabaseUrl();
  const frontend = new URL(config.projects[0].use.baseURL ?? '');
  const frontendRoot = new URL('../../frontend/', import.meta.url);
  const frontendRequire = createRequire(new URL('package.json', frontendRoot));
  const { preview } = (await import(
    pathToFileURL(frontendRequire.resolve('vite')).href
  )) as typeof import('vite');

  const apiPort = '3100';
  const backend = spawn(
    process.execPath,
    [fileURLToPath(new URL('../../dist/server.js', import.meta.url))],
    {
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        EVENTORA_HOST: '127.0.0.1',
        JWT_SECRET: randomBytes(32).toString('base64url'),
        NODE_ENV: 'test',
        PORT: apiPort,
        TRUSTED_PROXY_IPS: '',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
    },
  );
  const closed = new Promise<void>((resolve) =>
    backend.once('close', () => resolve()),
  );
  const stopBackend = async () => {
    backend.kill();
    await closed;
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const output = createInterface({ input: backend.stdout });
      const timer = setTimeout(
        () => finish(new Error('Timed out starting the E2E API.')),
        15_000,
      );

      function finish(error?: Error) {
        clearTimeout(timer);
        output.close();
        if (error) reject(error);
        else resolve();
      }

      backend.once('error', finish);
      backend.once('exit', (code) =>
        finish(new Error(`The E2E API exited with code ${code}.`)),
      );
      output.on('line', (line) => {
        if (line === `Eventora listening on port ${apiPort}`) finish();
      });
    });

    const previewServer = await preview({
      root: fileURLToPath(frontendRoot),
      configFile: false,
      preview: {
        host: frontend.hostname,
        port: Number(frontend.port),
        strictPort: true,
        proxy: { '/api': `http://127.0.0.1:${apiPort}` },
      },
    });

    return async () => {
      await Promise.all([previewServer.close(), stopBackend()]);
    };
  } catch (error) {
    await stopBackend();
    throw error;
  }
}
