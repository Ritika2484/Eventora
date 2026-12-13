import { defineConfig } from 'prisma/config';
import { getE2eDatabaseUrl } from './test/e2e/database-url.js';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: getE2eDatabaseUrl() },
});
