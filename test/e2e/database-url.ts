import 'dotenv/config';

function databaseTarget(url: URL) {
  const host = url.hostname.toLowerCase();
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(host);
  return `${loopback ? 'localhost' : host}:${url.port || '5432'}${decodeURIComponent(url.pathname)}`;
}

export function getE2eDatabaseUrl(): string {
  const connectionString = process.env.E2E_DATABASE_URL;
  const database = URL.parse(connectionString ?? '');
  if (
    !connectionString ||
    !database ||
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !decodeURIComponent(database.pathname).endsWith('_e2e')
  ) {
    throw new Error(
      'Set E2E_DATABASE_URL to a PostgreSQL database whose name ends in _e2e.',
    );
  }

  for (const name of ['DATABASE_URL', 'TEST_DATABASE_URL']) {
    const otherDatabase = URL.parse(process.env[name] ?? '');
    if (
      otherDatabase &&
      databaseTarget(database) === databaseTarget(otherDatabase)
    ) {
      throw new Error(
        `E2E_DATABASE_URL must point to a separate database from ${name}.`,
      );
    }
  }
  return connectionString;
}
