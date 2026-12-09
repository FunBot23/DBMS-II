import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

function buildPoolConfig() {
  let ssl =
    process.env.PGSSLMODE === 'disable'
      ? false
      : { rejectUnauthorized: false };

  if (process.env.DATABASE_URL) {
    let connectionString = process.env.DATABASE_URL.trim();
    try {
      const parsed = new URL(connectionString);
      const sslMode = parsed.searchParams.get('sslmode');
      if (sslMode === 'disable') {
        ssl = false;
      }
      if (sslMode) {
        parsed.searchParams.delete('sslmode');
        connectionString = parsed.toString();
      }
    } catch {
      // Leave connectionString as-is if URL parsing fails
    }

    return {
      connectionString,
      ssl,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    };
  }

  return {
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || 'postgres',
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    ssl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };
}

export const pool = new Pool(buildPoolConfig());
pool.on('error', (err) => {
  console.error('Unexpected idle PostgreSQL client error:', err.message);
});

export function query(text, params = []) {
  return pool.query(text, params);
}

export async function getDatabaseHealth() {
  const result = await query(
    `WITH counts AS (
       SELECT 'roles' AS table_name, COUNT(*)::int AS row_count FROM roles
       UNION ALL SELECT 'departments', COUNT(*)::int FROM departments
       UNION ALL SELECT 'locations', COUNT(*)::int FROM locations
       UNION ALL SELECT 'users', COUNT(*)::int FROM users
       UNION ALL SELECT 'assets', COUNT(*)::int FROM assets
       UNION ALL SELECT 'complaints', COUNT(*)::int FROM complaints
       UNION ALL SELECT 'maintenance_tasks', COUNT(*)::int FROM maintenance_tasks
     )
     SELECT current_database() AS database,
            current_user AS db_user,
            NOW() AS server_time,
            version() AS pg_version,
            (SELECT json_agg(counts ORDER BY table_name) FROM counts) AS tables`
  );

  const row = result.rows[0];
  return {
    status: 'ok',
    database: row.database,
    db_user: row.db_user,
    server_time: row.server_time,
    pg_version: row.pg_version,
    tables: row.tables || [],
  };
}
