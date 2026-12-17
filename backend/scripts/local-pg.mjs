import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const databaseDir = resolve(process.cwd(), '.pgdata');
const isInitialized = existsSync(resolve(databaseDir, 'PG_VERSION'));

const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'postgres',
  password: 'pymetdev',
  port: 5432,
  persistent: true,
});

async function main() {
  if (!isInitialized) {
    console.log('[local-pg] Initializing PostgreSQL data directory at', databaseDir);
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase('pymet_sharing');
    console.log('[local-pg] Created database pymet_sharing');
  } catch {
    // Database already exists
  }
  console.log('[local-pg] PostgreSQL ready on localhost:5432/pymet_sharing');

  const shutdown = async () => {
    console.log('[local-pg] Stopping PostgreSQL...');
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[local-pg] Failed:', err);
  process.exit(1);
});
