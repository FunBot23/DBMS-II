import { pool, getDatabaseHealth } from './db.js';

try {
  const health = await getDatabaseHealth();
  console.log('Connected to PostgreSQL:', health.database, 'as', health.db_user);
  console.table(health.tables);
} catch (err) {
  console.error('Database connection failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
