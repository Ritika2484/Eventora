import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const projectRoot = new URL('../', import.meta.url);
const prismaManifest = new URL('node_modules/prisma/package.json', projectRoot);

// npm can retain the Prisma CLI as an optional peer in production installs.
const includesDev = process.env.npm_config_include
  ?.split(/\s+/)
  .includes('dev');
const productionOnly = process.env.NODE_ENV === 'production' && !includesDev;

if (!productionOnly && existsSync(prismaManifest)) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) {
    throw new Error('Run the Prisma install hook through npm.');
  }

  execFileSync(process.execPath, [npmCli, 'run', 'db:generate'], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
}
