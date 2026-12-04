import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';

const router = Router();
router.use(requireAuth);

const ASSET_TYPES = [
  'street_light',
  'traffic_light',
  'waste_bin',
  'water_pipe',
  'park_equipment',
];
const ASSET_STATUSES = ['working', 'damaged', 'under_repair'];
const COMPLAINT_STATUSES = ['open', 'in_progress', 'closed'];
const COMPLAINT_PRIORITIES = ['low', 'medium', 'high'];
const TASK_STATUSES = ['pending', 'in_progress', 'done'];

function parseId(raw, label = 'ID') {
  const id = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    const err = new Error(`Invalid ${label}.`);
    err.status = 400;
    throw err;
  }
  return id;
}

function parseOptionalId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  return parseId(raw, 'reference ID');
}

function parseNonNegativeNumber(raw, label) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    const err = new Error(`${label} must be a number greater than or equal to 0.`);
    err.status = 400;
    throw err;
  }
  return num;
}

function handlePgError(err, res, next) {
  if (err.status) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: 'A record with that unique value already exists.' });
  }
  if (err.code === '23503') {
    return res.status(409).json({
      error: 'Cannot complete operation because this record is referenced by other table rows.',
    });
  }
  if (err.code === '23514') {
    return res.status(400).json({ error: `Constraint check failed: ${err.constraint || err.message}` });
  }
  if (err.code === '22P02') {
    return res.status(400).json({ error: 'Invalid input format for one or more fields.' });
  }
  return next(err);
}

/* ---------------- LOOKUPS & OVERVIEW ---------------- */

router.get('/lookups', async (req, res, next) => {
  try {
    const isCitizen = req.user.role_name === 'citizen';
    const [roles, departments, locations, technicians, citizens, assets, complaints] =
      await Promise.all([
        query(`SELECT role_id, role_name, description FROM roles ORDER BY role_id`),
        query(`SELECT department_id, name, budget, phone FROM departments ORDER BY name`),
        query(`SELECT location_id, district, street, description FROM locations ORDER BY district, street`),
        isCitizen
          ? Promise.resolve({ rows: [] })
          : query(
              `SELECT u.user_id, u.username, u.department_id, d.name AS department_name
               FROM users u
               JOIN roles r ON r.role_id = u.role_id
               LEFT JOIN departments d ON d.department_id = u.department_id
               WHERE r.role_name = 'technician'
               ORDER BY u.username`
            ),
        isCitizen
          ? Promise.resolve({ rows: [] })
          : query(
              `SELECT u.user_id, u.username, r.role_name
               FROM users u
               JOIN roles r ON r.role_id = u.role_id
               ORDER BY u.username`
            ),
        query(
          `SELECT a.asset_id, a.name, a.asset_type, a.status, l.district, l.street
           FROM assets a
           JOIN locations l ON l.location_id = a.location_id
           ORDER BY a.asset_id`
        ),
        isCitizen
          ? Promise.resolve({ rows: [] })
          : query(
              `SELECT c.complaint_id, c.title, c.status, c.priority, d.name AS department_name
               FROM complaints c
               JOIN departments d ON d.department_id = c.department_id
               ORDER BY c.complaint_id DESC`
            ),
      ]);

    res.json({
      roles: roles.rows,
      departments: departments.rows,
      locations: locations.rows,
      technicians: technicians.rows,
      users: citizens.rows,
      assets: assets.rows,
      complaints: complaints.rows,
      enums: {
        asset_types: ASSET_TYPES,
        asset_statuses: ASSET_STATUSES,
        complaint_statuses: COMPLAINT_STATUSES,
        complaint_priorities: COMPLAINT_PRIORITIES,
        task_statuses: TASK_STATUSES,
      },
    });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.get('/overview', async (req, res, next) => {
  try {
    const isCitizen = req.user.role_name === 'citizen';
    const isTech = req.user.role_name === 'technician';

    const kpis = await query(
      `SELECT
        (SELECT COUNT(*)::int FROM departments) AS departments_count,
        (SELECT COUNT(*)::int FROM locations) AS locations_count,
        (SELECT COUNT(*)::int FROM assets) AS assets_count,
        (SELECT COUNT(*)::int FROM assets WHERE status <> 'working') AS assets_needing_attention,
        (SELECT COUNT(*)::int FROM complaints WHERE ($1::boolean = FALSE OR user_id = $2)) AS complaints_count,
        (SELECT COUNT(*)::int FROM complaints WHERE status <> 'closed' AND ($1::boolean = FALSE OR user_id = $2)) AS open_complaints_count,
        (SELECT COUNT(*)::int FROM maintenance_tasks WHERE ($3::boolean = FALSE OR technician_id = $2)) AS tasks_count,
        (SELECT COUNT(*)::int FROM maintenance_tasks WHERE status <> 'done' AND ($3::boolean = FALSE OR technician_id = $2)) AS active_tasks_count,
        (SELECT COALESCE(SUM(cost), 0)::numeric(12,2) FROM maintenance_tasks) AS total_maintenance_cost,
        (SELECT COUNT(*)::int FROM users) AS users_count`,
      [isCitizen, req.user.user_id, isTech]
    );

    const urgentComplaints = await query(
      `SELECT c.complaint_id, c.title, c.priority, c.status, c.created_at,
              d.name AS department_name, l.district, l.street, u.username AS reporter
       FROM complaints c
       JOIN departments d ON d.department_id = c.department_id
       JOIN locations l ON l.location_id = c.location_id
       JOIN users u ON u.user_id = c.user_id
       WHERE c.status <> 'closed'
         AND ($1::boolean = FALSE OR c.user_id = $2)
       ORDER BY CASE c.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, c.created_at DESC
       LIMIT 6`,
      [isCitizen, req.user.user_id]
    );

    const damagedAssets = await query(
      `SELECT a.asset_id, a.name, a.asset_type, a.status, d.name AS department_name, l.district, l.street
       FROM assets a
       JOIN departments d ON d.department_id = a.department_id
       JOIN locations l ON l.location_id = a.location_id
       WHERE a.status <> 'working'
       ORDER BY CASE a.status WHEN 'damaged' THEN 1 ELSE 2 END, a.asset_id
       LIMIT 6`
    );

    res.json({
      kpis: kpis.rows[0],
      urgent_complaints: urgentComplaints.rows,
      damaged_assets: damagedAssets.rows,
    });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- ROLES ---------------- */

router.get('/roles', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT r.role_id, r.role_name, r.description,
              COUNT(u.user_id)::int AS user_count
       FROM roles r
       LEFT JOIN users u ON u.role_id = r.role_id
       GROUP BY r.role_id
       ORDER BY r.role_id`
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/roles', requireRoles('admin'), async (req, res, next) => {
  try {
    const roleName = String(req.body?.role_name || '').trim().toLowerCase();
    const description = String(req.body?.description || '').trim() || null;
    if (!roleName) {
      return res.status(400).json({ error: 'Role name is required.' });
    }
    const result = await query(
      `INSERT INTO roles (role_name, description) VALUES ($1, $2) RETURNING *`,
      [roleName, description]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/roles/:id', requireRoles('admin'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'role ID');
    const roleName = String(req.body?.role_name || '').trim().toLowerCase();
    const description = String(req.body?.description || '').trim() || null;
    if (!roleName) {
      return res.status(400).json({ error: 'Role name is required.' });
    }
    const result = await query(
      `UPDATE roles SET role_name = $1, description = $2 WHERE role_id = $3 RETURNING *`,
      [roleName, description, id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Role not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/roles/:id', requireRoles('admin'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'role ID');
    const result = await query(`DELETE FROM roles WHERE role_id = $1 RETURNING role_id`, [id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Role not found.' });
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- USERS ---------------- */

router.get('/users', requireRoles('admin', 'employee', 'technician'), async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT u.user_id, u.username, u.email, u.role_id, r.role_name,
              u.department_id, d.name AS department_name, u.created_at
       FROM users u
       JOIN roles r ON r.role_id = u.role_id
       LEFT JOIN departments d ON d.department_id = u.department_id
       ORDER BY u.user_id`
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/users', requireRoles('admin'), async (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const roleId = parseId(req.body?.role_id, 'role');
    const departmentId = parseOptionalId(req.body?.department_id);

    if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    if (!email.includes('@')) return res.status(400).json({ error: 'Valid email is required.' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

    const passwordHash = await bcrypt.hash(password, 6);
    const result = await query(
      `INSERT INTO users (username, password_hash, email, role_id, department_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING user_id, username, email, role_id, department_id, created_at`,
      [username, passwordHash, email, roleId, departmentId]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/users/:id', requireRoles('admin'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'user ID');
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const roleId = parseId(req.body?.role_id, 'role');
    const departmentId = parseOptionalId(req.body?.department_id);

    if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    if (!email.includes('@')) return res.status(400).json({ error: 'Valid email is required.' });

    let result;
    if (password) {
      if (password.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      const passwordHash = await bcrypt.hash(password, 6);
      result = await query(
        `UPDATE users
         SET username = $1, email = $2, password_hash = $3, role_id = $4, department_id = $5
         WHERE user_id = $6
         RETURNING user_id, username, email, role_id, department_id, created_at`,
        [username, email, passwordHash, roleId, departmentId, id]
      );
    } else {
      result = await query(
        `UPDATE users
         SET username = $1, email = $2, role_id = $3, department_id = $4
         WHERE user_id = $5
         RETURNING user_id, username, email, role_id, department_id, created_at`,
        [username, email, roleId, departmentId, id]
      );
    }
    if (!result.rows[0]) return res.status(404).json({ error: 'User not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/users/:id', requireRoles('admin'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'user ID');
    if (id === req.user.user_id) {
      return res.status(400).json({ error: 'You cannot delete your own active session account.' });
    }
    const result = await query(`DELETE FROM users WHERE user_id = $1 RETURNING user_id`, [id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'User not found.' });
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- DEPARTMENTS ---------------- */

router.get('/departments', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT d.department_id, d.name, d.budget, d.phone, d.created_at, d.updated_at,
              (SELECT COUNT(*)::int FROM assets a WHERE a.department_id = d.department_id) AS asset_count,
              (SELECT COUNT(*)::int FROM complaints c WHERE c.department_id = d.department_id) AS complaint_count
       FROM departments d
       ORDER BY d.department_id`
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/departments', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const budget = parseNonNegativeNumber(req.body?.budget ?? 0, 'Budget');
    const phone = String(req.body?.phone || '').trim() || null;
    if (!name) return res.status(400).json({ error: 'Department name is required.' });

    const result = await query(
      `INSERT INTO departments (name, budget, phone) VALUES ($1, $2, $3) RETURNING *`,
      [name, budget, phone]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/departments/:id', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'department ID');
    const name = String(req.body?.name || '').trim();
    const budget = parseNonNegativeNumber(req.body?.budget ?? 0, 'Budget');
    const phone = String(req.body?.phone || '').trim() || null;
    if (!name) return res.status(400).json({ error: 'Department name is required.' });

    const result = await query(
      `UPDATE departments
       SET name = $1, budget = $2, phone = $3, updated_at = CURRENT_TIMESTAMP
       WHERE department_id = $4
       RETURNING *`,
      [name, budget, phone, id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Department not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/departments/:id', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'department ID');
    const result = await query(
      `DELETE FROM departments WHERE department_id = $1 RETURNING department_id`,
      [id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Department not found.' });
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- LOCATIONS ---------------- */

router.get('/locations', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT l.location_id, l.district, l.street, l.description,
              (SELECT COUNT(*)::int FROM assets a WHERE a.location_id = l.location_id) AS asset_count,
              (SELECT COUNT(*)::int FROM complaints c WHERE c.location_id = l.location_id) AS complaint_count
       FROM locations l
       ORDER BY l.location_id`
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/locations', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const district = String(req.body?.district || '').trim();
    const street = String(req.body?.street || '').trim();
    const description = String(req.body?.description || '').trim() || null;
    if (!district || !street) {
      return res.status(400).json({ error: 'District and street are required.' });
    }
    const result = await query(
      `INSERT INTO locations (district, street, description) VALUES ($1, $2, $3) RETURNING *`,
      [district, street, description]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/locations/:id', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'location ID');
    const district = String(req.body?.district || '').trim();
    const street = String(req.body?.street || '').trim();
    const description = String(req.body?.description || '').trim() || null;
    if (!district || !street) {
      return res.status(400).json({ error: 'District and street are required.' });
    }
    const result = await query(
      `UPDATE locations SET district = $1, street = $2, description = $3 WHERE location_id = $4 RETURNING *`,
      [district, street, description, id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Location not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/locations/:id', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'location ID');
    const result = await query(
      `DELETE FROM locations WHERE location_id = $1 RETURNING location_id`,
      [id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Location not found.' });
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- ASSETS ---------------- */

router.get('/assets', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];
    if (req.query.status && ASSET_STATUSES.includes(req.query.status)) {
      params.push(req.query.status);
      conditions.push(`a.status = $${params.length}`);
    }
    if (req.query.asset_type && ASSET_TYPES.includes(req.query.asset_type)) {
      params.push(req.query.asset_type);
      conditions.push(`a.asset_type = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim()}%`);
      conditions.push(`(a.name ILIKE $${params.length} OR l.district ILIKE $${params.length} OR l.street ILIKE $${params.length})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
      `SELECT a.asset_id, a.department_id, d.name AS department_name,
              a.location_id, l.district, l.street,
              a.name, a.asset_type, a.status,
              TO_CHAR(a.installed_on, 'YYYY-MM-DD') AS installed_on
       FROM assets a
       JOIN departments d ON d.department_id = a.department_id
       JOIN locations l ON l.location_id = a.location_id
       ${where}
       ORDER BY a.asset_id`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/assets', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const departmentId = parseId(req.body?.department_id, 'department');
    const locationId = parseId(req.body?.location_id, 'location');
    const assetType = String(req.body?.asset_type || '').trim();
    const status = String(req.body?.status || 'working').trim();
    const installedOn = req.body?.installed_on || null;

    if (!name) return res.status(400).json({ error: 'Asset name is required.' });
    if (!ASSET_TYPES.includes(assetType)) {
      return res.status(400).json({ error: `Asset type must be one of: ${ASSET_TYPES.join(', ')}` });
    }
    if (!ASSET_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Asset status must be one of: ${ASSET_STATUSES.join(', ')}` });
    }

    const result = await query(
      `INSERT INTO assets (department_id, location_id, name, asset_type, status, installed_on)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE))
       RETURNING asset_id, department_id, location_id, name, asset_type, status,
                 TO_CHAR(installed_on, 'YYYY-MM-DD') AS installed_on`,
      [departmentId, locationId, name, assetType, status, installedOn]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/assets/:id', requireRoles('admin', 'employee', 'technician'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'asset ID');

    if (req.user.role_name === 'technician') {
      const status = String(req.body?.status || '').trim();
      if (!ASSET_STATUSES.includes(status)) {
        return res.status(400).json({ error: `Status must be one of: ${ASSET_STATUSES.join(', ')}` });
      }
      const result = await query(
        `UPDATE assets SET status = $1 WHERE asset_id = $2
         RETURNING asset_id, department_id, location_id, name, asset_type, status,
                   TO_CHAR(installed_on, 'YYYY-MM-DD') AS installed_on`,
        [status, id]
      );
      if (!result.rows[0]) return res.status(404).json({ error: 'Asset not found.' });
      return res.json(result.rows[0]);
    }

    const name = String(req.body?.name || '').trim();
    const departmentId = parseId(req.body?.department_id, 'department');
    const locationId = parseId(req.body?.location_id, 'location');
    const assetType = String(req.body?.asset_type || '').trim();
    const status = String(req.body?.status || 'working').trim();
    const installedOn = req.body?.installed_on || null;

    if (!name) return res.status(400).json({ error: 'Asset name is required.' });
    if (!ASSET_TYPES.includes(assetType)) {
      return res.status(400).json({ error: `Asset type must be one of: ${ASSET_TYPES.join(', ')}` });
    }
    if (!ASSET_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Asset status must be one of: ${ASSET_STATUSES.join(', ')}` });
    }

    const result = await query(
      `UPDATE assets
       SET department_id = $1, location_id = $2, name = $3, asset_type = $4, status = $5,
           installed_on = COALESCE($6::date, installed_on)
       WHERE asset_id = $7
       RETURNING asset_id, department_id, location_id, name, asset_type, status,
                 TO_CHAR(installed_on, 'YYYY-MM-DD') AS installed_on`,
      [departmentId, locationId, name, assetType, status, installedOn, id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Asset not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/assets/:id', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'asset ID');
    const result = await query(`DELETE FROM assets WHERE asset_id = $1 RETURNING asset_id`, [id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Asset not found.' });
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- COMPLAINTS ---------------- */

router.get('/complaints', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];

    if (req.user.role_name === 'citizen') {
      params.push(req.user.user_id);
      conditions.push(`c.user_id = $${params.length}`);
    }
    if (req.query.status && COMPLAINT_STATUSES.includes(req.query.status)) {
      params.push(req.query.status);
      conditions.push(`c.status = $${params.length}`);
    }
    if (req.query.priority && COMPLAINT_PRIORITIES.includes(req.query.priority)) {
      params.push(req.query.priority);
      conditions.push(`c.priority = $${params.length}`);
    }
    if (req.query.q) {
      params.push(`%${String(req.query.q).trim()}%`);
      conditions.push(`(c.title ILIKE $${params.length} OR COALESCE(c.description,'') ILIKE $${params.length} OR l.district ILIKE $${params.length})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
      `SELECT c.complaint_id, c.user_id, u.username AS reporter,
              c.location_id, l.district, l.street,
              c.department_id, d.name AS department_name,
              c.title, c.description, c.status, c.priority, c.created_at
       FROM complaints c
       JOIN users u ON u.user_id = c.user_id
       JOIN locations l ON l.location_id = c.location_id
       JOIN departments d ON d.department_id = c.department_id
       ${where}
       ORDER BY c.complaint_id DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/complaints', requireRoles('admin', 'employee', 'citizen'), async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim() || null;
    const locationId = parseId(req.body?.location_id, 'location');
    const departmentId = parseId(req.body?.department_id, 'department');
    const priority = String(req.body?.priority || 'medium').trim();
    const isCitizen = req.user.role_name === 'citizen';
    const status = isCitizen ? 'open' : String(req.body?.status || 'open').trim();
    const userId = isCitizen ? req.user.user_id : parseOptionalId(req.body?.user_id) || req.user.user_id;

    if (!title) return res.status(400).json({ error: 'Complaint title is required.' });
    if (!COMPLAINT_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: `Priority must be one of: ${COMPLAINT_PRIORITIES.join(', ')}` });
    }
    if (!COMPLAINT_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${COMPLAINT_STATUSES.join(', ')}` });
    }

    const result = await query(
      `INSERT INTO complaints (user_id, location_id, department_id, title, description, status, priority)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [userId, locationId, departmentId, title, description, status, priority]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/complaints/:id', requireRoles('admin', 'employee', 'technician', 'citizen'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'complaint ID');
    const existing = await query(`SELECT * FROM complaints WHERE complaint_id = $1`, [id]);
    const row = existing.rows[0];
    if (!row) return res.status(404).json({ error: 'Complaint not found.' });

    if (req.user.role_name === 'citizen') {
      if (row.user_id !== req.user.user_id) {
        return res.status(403).json({ error: 'You can only edit your own complaints.' });
      }
      if (row.status !== 'open') {
        return res.status(403).json({ error: 'Only open complaints can be edited by citizens.' });
      }
      const title = String(req.body?.title || '').trim();
      const description = String(req.body?.description || '').trim() || null;
      const priority = String(req.body?.priority || row.priority).trim();
      const locationId = parseId(req.body?.location_id ?? row.location_id, 'location');
      const departmentId = parseId(req.body?.department_id ?? row.department_id, 'department');
      if (!title) return res.status(400).json({ error: 'Complaint title is required.' });
      if (!COMPLAINT_PRIORITIES.includes(priority)) {
        return res.status(400).json({ error: 'Invalid priority.' });
      }
      const result = await query(
        `UPDATE complaints
         SET title = $1, description = $2, priority = $3, location_id = $4, department_id = $5
         WHERE complaint_id = $6 RETURNING *`,
        [title, description, priority, locationId, departmentId, id]
      );
      return res.json(result.rows[0]);
    }

    if (req.user.role_name === 'technician') {
      const status = String(req.body?.status || '').trim();
      if (!COMPLAINT_STATUSES.includes(status)) {
        return res.status(400).json({ error: `Status must be one of: ${COMPLAINT_STATUSES.join(', ')}` });
      }
      const result = await query(
        `UPDATE complaints SET status = $1 WHERE complaint_id = $2 RETURNING *`,
        [status, id]
      );
      return res.json(result.rows[0]);
    }

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim() || null;
    const locationId = parseId(req.body?.location_id, 'location');
    const departmentId = parseId(req.body?.department_id, 'department');
    const userId = parseId(req.body?.user_id ?? row.user_id, 'reporter');
    const status = String(req.body?.status || row.status).trim();
    const priority = String(req.body?.priority || row.priority).trim();

    if (!title) return res.status(400).json({ error: 'Complaint title is required.' });
    if (!COMPLAINT_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${COMPLAINT_STATUSES.join(', ')}` });
    }
    if (!COMPLAINT_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: `Priority must be one of: ${COMPLAINT_PRIORITIES.join(', ')}` });
    }

    const result = await query(
      `UPDATE complaints
       SET user_id = $1, location_id = $2, department_id = $3, title = $4,
           description = $5, status = $6, priority = $7
       WHERE complaint_id = $8
       RETURNING *`,
      [userId, locationId, departmentId, title, description, status, priority, id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/complaints/:id', requireRoles('admin', 'employee', 'citizen'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'complaint ID');
    const existing = await query(`SELECT user_id, status FROM complaints WHERE complaint_id = $1`, [id]);
    const row = existing.rows[0];
    if (!row) return res.status(404).json({ error: 'Complaint not found.' });

    if (req.user.role_name === 'citizen') {
      if (row.user_id !== req.user.user_id || row.status !== 'open') {
        return res.status(403).json({ error: 'Citizens can only delete their own open complaints.' });
      }
    }

    await query(`DELETE FROM complaints WHERE complaint_id = $1`, [id]);
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

/* ---------------- MAINTENANCE TASKS ---------------- */

router.get('/tasks', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];

    if (req.user.role_name === 'citizen') {
      params.push(req.user.user_id);
      conditions.push(`c.user_id = $${params.length}`);
    } else if (req.user.role_name === 'technician' && req.query.mine === 'true') {
      params.push(req.user.user_id);
      conditions.push(`t.technician_id = $${params.length}`);
    }
    if (req.query.status && TASK_STATUSES.includes(req.query.status)) {
      params.push(req.query.status);
      conditions.push(`t.status = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
      `SELECT t.task_id, t.complaint_id, c.title AS complaint_title,
              t.asset_id, a.name AS asset_name,
              t.technician_id, u.username AS technician_name,
              TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
              t.status, t.cost
       FROM maintenance_tasks t
       LEFT JOIN complaints c ON c.complaint_id = t.complaint_id
       LEFT JOIN assets a ON a.asset_id = t.asset_id
       LEFT JOIN users u ON u.user_id = t.technician_id
       ${where}
       ORDER BY t.task_id DESC`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.post('/tasks', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const complaintId = parseOptionalId(req.body?.complaint_id);
    const assetId = parseOptionalId(req.body?.asset_id);
    const technicianId = parseOptionalId(req.body?.technician_id);
    const scheduledDate = req.body?.scheduled_date || null;
    const status = String(req.body?.status || 'pending').trim();
    const cost = parseNonNegativeNumber(req.body?.cost ?? 0, 'Cost');

    if (!complaintId && !assetId) {
      return res.status(400).json({
        error: 'Select at least one target: a complaint or an asset (chk_task_has_target).',
      });
    }
    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${TASK_STATUSES.join(', ')}` });
    }

    const result = await query(
      `INSERT INTO maintenance_tasks (complaint_id, asset_id, technician_id, scheduled_date, status, cost)
       VALUES ($1, $2, $3, $4::date, $5, $6)
       RETURNING task_id, complaint_id, asset_id, technician_id,
                 TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, status, cost`,
      [complaintId, assetId, technicianId, scheduledDate, status, cost]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.put('/tasks/:id', requireRoles('admin', 'employee', 'technician'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'task ID');

    if (req.user.role_name === 'technician') {
      const status = String(req.body?.status || '').trim();
      const cost = parseNonNegativeNumber(req.body?.cost ?? 0, 'Cost');
      if (!TASK_STATUSES.includes(status)) {
        return res.status(400).json({ error: `Status must be one of: ${TASK_STATUSES.join(', ')}` });
      }
      const result = await query(
        `UPDATE maintenance_tasks SET status = $1, cost = $2 WHERE task_id = $3
         RETURNING task_id, complaint_id, asset_id, technician_id,
                   TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, status, cost`,
        [status, cost, id]
      );
      if (!result.rows[0]) return res.status(404).json({ error: 'Maintenance task not found.' });
      return res.json(result.rows[0]);
    }

    const complaintId = parseOptionalId(req.body?.complaint_id);
    const assetId = parseOptionalId(req.body?.asset_id);
    const technicianId = parseOptionalId(req.body?.technician_id);
    const scheduledDate = req.body?.scheduled_date || null;
    const status = String(req.body?.status || 'pending').trim();
    const cost = parseNonNegativeNumber(req.body?.cost ?? 0, 'Cost');

    if (!complaintId && !assetId) {
      return res.status(400).json({
        error: 'Select at least one target: a complaint or an asset (chk_task_has_target).',
      });
    }
    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${TASK_STATUSES.join(', ')}` });
    }

    const result = await query(
      `UPDATE maintenance_tasks
       SET complaint_id = $1, asset_id = $2, technician_id = $3,
           scheduled_date = $4::date, status = $5, cost = $6
       WHERE task_id = $7
       RETURNING task_id, complaint_id, asset_id, technician_id,
                 TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, status, cost`,
      [complaintId, assetId, technicianId, scheduledDate, status, cost, id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Maintenance task not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    handlePgError(err, res, next);
  }
});

router.delete('/tasks/:id', requireRoles('admin', 'employee'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'task ID');
    const result = await query(
      `DELETE FROM maintenance_tasks WHERE task_id = $1 RETURNING task_id`,
      [id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Maintenance task not found.' });
    res.json({ deleted: id });
  } catch (err) {
    handlePgError(err, res, next);
  }
});

export default router;
