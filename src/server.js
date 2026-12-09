import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { getDatabaseHealth } from './db.js';
import { attachUser } from './auth.js';
import authRoutes from './routes/auth.js';
import crudRoutes from './routes/crud.js';
import analyticsRoutes from './routes/analytics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '../public');

export const app = express();
app.set('trust proxy', 1);

app.get(['/api/ping', '/healthz'], (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use(express.json());
app.use(attachUser);
app.use(express.static(publicDir));

app.get('/api/health', async (_req, res) => {
  try {
    const health = await getDatabaseHealth();
    res.json(health);
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api', crudRoutes);
app.use('/api/analytics', analyticsRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

const port = Number(process.env.PORT || 3000);
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Smart City Interface running on port ${port}`);
  });
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 120000;
}
