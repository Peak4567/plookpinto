import pg from 'pg';

// The payment server connects as the Postgres owner role (DATABASE_URL). This role bypasses RLS and is
// used only for the service-only SQL functions (see docs/AUTH-MIGRATION-DESIGN.md §E.4, Q7).
// The pool is created lazily so importing this module never opens a connection, and tests can inject a stub.

const { Pool } = pg;

let activePool: pg.Pool | null = null;

const createPool = (): pg.Pool => {
  const connectionString = (process.env['DATABASE_URL'] ?? '').trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }
  const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  const pool = new Pool({
    connectionString,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });
  pool.on('error', (err) => {
    console.error('[db] PostgreSQL pool error:', err.message);
  });
  return pool;
};

export const getPool = (): pg.Pool => {
  if (!activePool) activePool = createPool();
  return activePool;
};

/** Test hook: replace the pool with a stub. Pass null to reset to the lazily created real pool. */
export const setPool = (pool: pg.Pool | null): void => {
  activePool = pool;
};

export const closePool = async (): Promise<void> => {
  if (activePool) {
    const p = activePool;
    activePool = null;
    await p.end();
  }
};
