import 'dotenv/config';

export function getTestDatabaseUrl(): string {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl) {
    throw new Error('Set TEST_DATABASE_URL for the integration database.');
  }

  const testDatabase = URL.parse(testDatabaseUrl);
  const developmentDatabase = URL.parse(process.env.DATABASE_URL ?? '');
  if (
    testDatabase &&
    developmentDatabase &&
    testDatabase.hostname.toLowerCase() ===
      developmentDatabase.hostname.toLowerCase() &&
    (testDatabase.port || '5432') === (developmentDatabase.port || '5432') &&
    decodeURIComponent(testDatabase.pathname) ===
      decodeURIComponent(developmentDatabase.pathname)
  ) {
    throw new Error('TEST_DATABASE_URL must point to a separate database.');
  }

  return testDatabaseUrl;
}
