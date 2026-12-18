import { Router } from 'express';
import { query } from '../db.js';
import { requireRoles } from '../auth.js';

const router = Router();
router.use(requireRoles('admin', 'employee', 'technician'));

export const ANALYTICAL_QUERIES = [
  {
    id: 'q1_open_complaints_by_district',
    title: 'Non-closed complaints per district',
    author: 'Romina Sonboldoust',
    category: 'LEFT JOIN + GROUP BY + COUNT',
    summary: 'Counts open and in-progress complaints per district, including districts with a zero count.',
    chartLabel: 'district',
    chartValue: 'open_complaints',
    sql: `SELECT l.district, COUNT(c.complaint_id) AS open_complaints
FROM locations l LEFT JOIN complaints c
  ON c.location_id = l.location_id AND c.status <> 'closed'
GROUP BY l.district ORDER BY open_complaints DESC, l.district;`,
  },
  {
    id: 'q2_completed_repair_cost_by_asset_type',
    title: 'Completed repair cost per asset type',
    author: 'Romina Sonboldoust',
    category: 'JOIN + GROUP BY + AVG + SUM',
    summary: 'Shows completed task counts, average repair cost, and total repair cost by asset type.',
    chartLabel: 'asset_type',
    chartValue: 'total_repair_cost',
    sql: `SELECT a.asset_type, COUNT(t.task_id) AS completed_tasks,
       ROUND(AVG(t.cost), 2) AS average_repair_cost,
       ROUND(SUM(t.cost), 2) AS total_repair_cost
FROM assets a JOIN maintenance_tasks t ON t.asset_id = a.asset_id
WHERE t.status = 'done'
GROUP BY a.asset_type ORDER BY total_repair_cost DESC, a.asset_type;`,
  },
  {
    id: 'q3_technician_workload',
    title: 'Technician workload',
    author: 'Imo Christabel',
    category: 'JOIN + FILTER + HAVING',
    summary: 'Counts pending and in-progress tasks for technicians with two or more active tasks.',
    chartLabel: 'technician',
    chartValue: 'open_tasks',
    sql: `SELECT u.username AS technician, d.name AS department, COUNT(*) AS open_tasks,
  COUNT(*) FILTER (WHERE t.status = 'pending') AS pending_tasks,
  COUNT(*) FILTER (WHERE t.status = 'in_progress') AS in_progress_tasks
FROM maintenance_tasks t
JOIN users u ON u.user_id = t.technician_id
LEFT JOIN departments d ON d.department_id = u.department_id
WHERE t.status IN ('pending', 'in_progress')
GROUP BY u.username, d.name
HAVING COUNT(*) >= 2
ORDER BY open_tasks DESC, u.username;`,
  },
  {
    id: 'q4_department_complaints_cost_budget',
    title: 'Department complaints, maintenance cost and budget',
    author: 'Imo Christabel',
    category: 'JOIN + Scalar Subquery + SUM',
    summary: 'Counts complaints per department and sums maintenance costs linked through department assets.',
    chartLabel: 'department',
    chartValue: 'total_maintenance_cost',
    sql: `SELECT d.name AS department, d.budget,
       (SELECT COUNT(*) FROM complaints c
        WHERE c.department_id = d.department_id) AS total_complaints,
       SUM(t.cost) AS total_maintenance_cost
FROM departments d
JOIN assets a ON a.department_id = d.department_id
JOIN maintenance_tasks t ON t.asset_id = a.asset_id
GROUP BY d.department_id, d.name, d.budget
ORDER BY total_maintenance_cost DESC;`,
  },
  {
    id: 'q5_assets_without_completed_maintenance',
    title: 'Assets without completed maintenance',
    author: 'Victor Eshiet',
    category: 'Correlated NOT EXISTS Subquery',
    summary: 'Lists infrastructure assets that do not have any completed (done) maintenance task.',
    chartLabel: null,
    chartValue: null,
    sql: `SELECT
    a.asset_id,
    a.name AS asset_name,
    a.asset_type,
    a.status AS asset_status,
    a.location_id,
    a.department_id
FROM assets a
WHERE NOT EXISTS (
    SELECT 1
    FROM maintenance_tasks mt
    WHERE mt.asset_id = a.asset_id
      AND mt.status = 'done'
)
ORDER BY a.asset_id;`,
  },
  {
    id: 'q6_districts_above_avg_complaints',
    title: 'Districts above average complaint volume',
    author: 'Victor Eshiet',
    category: 'GROUP BY + HAVING + Nested Subquery',
    summary: 'Counts complaints by district and returns districts exceeding the city-wide district average.',
    chartLabel: 'district',
    chartValue: 'total_complaints',
    sql: `SELECT
    l.district,
    COUNT(c.complaint_id) AS total_complaints
FROM locations l
JOIN complaints c ON l.location_id = c.location_id
GROUP BY l.district
HAVING COUNT(c.complaint_id) > (
    SELECT AVG(district_complaints)
    FROM (
        SELECT COUNT(c2.complaint_id) AS district_complaints
        FROM locations l2
        LEFT JOIN complaints c2 ON l2.location_id = c2.location_id
        GROUP BY l2.district
    ) AS avg_per_district
)
ORDER BY total_complaints DESC, l.district;`,
  },
  {
    id: 'q7_full_complaint_report',
    title: 'Full complaint report',
    author: 'Ikenna Ahamefula',
    category: 'Multi-Table INNER & LEFT JOIN + COALESCE',
    summary: 'Joins complaints with reporter, location, department, maintenance tasks, and assigned technician.',
    chartLabel: null,
    chartValue: null,
    sql: `SELECT
  c.complaint_id,
  c.title AS complaint_title,
  c.priority,
  c.status AS complaint_status,
  c.created_at,
  citizen.username AS citizen_username,
  citizen.email AS citizen_email,
  l.district,
  l.street,
  d.name AS department_name,
  t.task_id,
  t.status AS task_status,
  t.scheduled_date,
  t.cost AS task_cost,
  COALESCE(tech.username, 'Unassigned') AS technician_username
FROM public.complaints c
INNER JOIN public.users citizen
  ON citizen.user_id = c.user_id
INNER JOIN public.locations l
  ON l.location_id = c.location_id
INNER JOIN public.departments d
  ON d.department_id = c.department_id
LEFT JOIN public.maintenance_tasks t
  ON t.complaint_id = c.complaint_id
LEFT JOIN public.users tech
  ON tech.user_id = t.technician_id
ORDER BY c.complaint_id ASC, t.task_id ASC;`,
  },
  {
    id: 'q8_open_complaints_older_than_14_days',
    title: 'Open complaints older than 14 days',
    author: 'Armin Khabazha',
    category: 'Multi-Table JOIN + INTERVAL Filter',
    summary: 'Lists open complaints older than 14 days with department, location, and reporter details.',
    chartLabel: null,
    chartValue: null,
    sql: `SELECT
  c.complaint_id,
  c.title,
  c.priority,
  c.created_at,
  d.name AS department,
  l.district,
  l.street,
  u.username AS reporter
FROM complaints c
JOIN departments d ON d.department_id = c.department_id
JOIN locations l ON l.location_id = c.location_id
JOIN users u ON u.user_id = c.user_id
WHERE c.status = 'open'
  AND c.created_at < CURRENT_TIMESTAMP - INTERVAL '14 days'
ORDER BY c.created_at ASC, c.complaint_id;`,
  },
];

router.get('/queries', (_req, res) => {
  res.json(ANALYTICAL_QUERIES);
});

router.get('/queries/:id', async (req, res, next) => {
  try {
    const item = ANALYTICAL_QUERIES.find((q) => q.id === req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Unknown query ID.' });
    }
    const started = Date.now();
    const result = await query(item.sql);
    res.json({
      ...item,
      duration_ms: Date.now() - started,
      row_count: result.rows.length,
      columns: result.fields.map((f) => f.name),
      rows: result.rows,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/routines', async (_req, res, next) => {
  try {
    const routines = await query(
      `SELECT p.proname AS name,
              CASE p.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'f' THEN 'FUNCTION' ELSE p.prokind::text END AS kind,
              pg_get_function_identity_arguments(p.oid) AS arguments,
              pg_get_function_result(p.oid) AS returns,
              l.lanname AS language
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_language l ON l.oid = p.prolang
       WHERE n.nspname = 'public'
         AND p.proname <> 'rls_auto_enable'
       ORDER BY kind, name`
    );

    const triggers = await query(
      `SELECT trigger_name AS name,
              event_object_table AS table_name,
              action_timing AS timing,
              STRING_AGG(event_manipulation, ', ' ORDER BY event_manipulation) AS events,
              action_statement AS action
       FROM information_schema.triggers
       WHERE trigger_schema = 'public'
       GROUP BY trigger_name, event_object_table, action_timing, action_statement
       ORDER BY table_name, name`
    );

    res.json({
      routines: routines.rows,
      triggers: triggers.rows,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
