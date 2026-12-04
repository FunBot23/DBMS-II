import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import {
  BCRYPT_ROUNDS,
  createSessionToken,
  setSessionCookie,
  clearSessionCookie,
} from '../auth.js';

const router = Router();

router.get('/me', (req, res) => {
  res.json({ user: req.user || null });
});

router.post('/login', async (req, res, next) => {
  try {
    const identifier = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Username (or email) and password are required.' });
    }

    const result = await query(
      `SELECT u.user_id, u.username, u.email, u.password_hash, u.role_id,
              r.role_name, u.department_id, d.name AS department_name
       FROM users u
       JOIN roles r ON r.role_id = u.role_id
       LEFT JOIN departments d ON d.department_id = u.department_id
       WHERE LOWER(u.username) = LOWER($1) OR LOWER(u.email) = LOWER($1)
       LIMIT 1`,
      [identifier]
    );

    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const safeUser = {
      user_id: user.user_id,
      username: user.username,
      email: user.email,
      role_id: user.role_id,
      role_name: user.role_name,
      department_id: user.department_id,
      department_name: user.department_name,
    };

    const token = createSessionToken(safeUser);
    setSessionCookie(res, token);
    return res.json({ user: safeUser });
  } catch (err) {
    return next(err);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (username.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }
    if (!email.includes('@')) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const roleResult = await query(
      `SELECT role_id, role_name FROM roles WHERE role_name = 'citizen' LIMIT 1`
    );
    const citizenRole = roleResult.rows[0];
    if (!citizenRole) {
      return res.status(500).json({ error: 'Citizen role is missing from the roles table.' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const inserted = await query(
      `INSERT INTO users (username, password_hash, email, role_id, department_id)
       VALUES ($1, $2, $3, $4, NULL)
       RETURNING user_id, username, email, role_id, department_id, created_at`,
      [username, passwordHash, email, citizenRole.role_id]
    );

    const safeUser = {
      ...inserted.rows[0],
      role_name: citizenRole.role_name,
      department_name: null,
    };

    const token = createSessionToken(safeUser);
    setSessionCookie(res, token);
    return res.status(201).json({ user: safeUser });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That username or email is already registered.' });
    }
    return next(err);
  }
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

export default router;
