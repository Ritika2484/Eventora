import { afterAll, expect, it } from 'vitest';
import { getPrisma } from '../../src/db.js';

const prisma = getPrisma();

afterAll(() => prisma.$disconnect());

it('reuses the Prisma client and queries the integration database', async () => {
  expect(getPrisma()).toBe(prisma);

  const url = new URL(process.env.TEST_DATABASE_URL ?? '');
  const expectedDatabase = decodeURIComponent(url.pathname.slice(1));
  const databases = await prisma.$queryRaw<{ name: string }[]>`
    SELECT current_database()::text AS name
  `;

  expect(databases).toEqual([{ name: expectedDatabase }]);
});
