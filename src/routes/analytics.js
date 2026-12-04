import { Router } from 'express';
import { query } from '../db.js';
import { requireRoles } from '../auth.js';

const router = Router();
router.use(requireRoles('admin', 'employee', 'technician'));

export const ANALYTICAL_QUERIES = [
  {
    id: 'department_workload',
    title: 'Department Budget, Assets & Maintenance Spend',
    category: 'JOIN + GROUP BY + SUM + COUNT',
    summary: 'Compares each municipal department budget against active assets, open complaints, and total repair spend.',
    chartLabel: 'department',
    chartValue: 'maintenance_spend',
    sql: `WITH dept_assets AS (
  SELECT department_id, COUNT(*)::int AS asset_count
  FROM assets
  GROUP BY department_id
),
dept_complaints AS (
  SELECT
    department_id,
    COUNT(*)::int AS total_complaints,
    COUNT(*) FILTER (WHERE status <> 'closed')::int AS open_complaints
  FROM complaints
  GROUP BY department_id
),
dept_tasks AS (
  SELECT department_id, SUM(cost) AS maintenance_spend
  FROM (
    SELECT a.department_id, t.task_id, t.cost
    FROM maintenance_tasks t
    JOIN assets a ON a.asset_id = t.asset_id
    UNION
    SELECT c.department_id, t.task_id, t.cost
    FROM maintenance_tasks t
    JOIN complaints c ON c.complaint_id = t.complaint_id
  ) distinct_tasks
  GROUP BY department_id
)
SELECT
  d.name AS department,
  d.budget::numeric(12,2) AS annual_budget,
  COALESCE(da.asset_count, 0) AS asset_count,
  COALESCE(dc.total_complaints, 0) AS total_complaints,
  COALESCE(dc.open_complaints, 0) AS open_complaints,
  COALESCE(dt.maintenance_spend, 0)::numeric(12,2) AS maintenance_spend,
  ROUND(
    CASE WHEN d.budget > 0 THEN (COALESCE(dt.maintenance_spend, 0) / d.budget) * 100 ELSE 0 END,
    2
  ) AS budget_used_pct
FROM departments d
LEFT JOIN dept_assets da ON da.department_id = d.department_id
LEFT JOIN dept_complaints dc ON dc.department_id = d.department_id
LEFT JOIN dept_tasks dt ON dt.department_id = d.department_id
ORDER BY maintenance_spend DESC, d.name;`,
  },
  {
    id: 'district_risk',
    title: 'District Infrastructure Risk Ranking',
    category: 'JOIN + FILTER + ORDER BY',
    summary: 'Ranks districts by damaged or under-repair assets and high-priority resident complaints.',
    chartLabel: 'district',
    chartValue: 'issues_total',
    sql: `SELECT
  l.district,
  COUNT(DISTINCT a.asset_id)::int AS total_assets,
  COUNT(DISTINCT a.asset_id) FILTER (WHERE a.status <> 'working')::int AS faulty_assets,
  COUNT(DISTINCT c.complaint_id)::int AS total_complaints,
  COUNT(DISTINCT c.complaint_id) FILTER (WHERE c.priority = 'high' AND c.status <> 'closed')::int AS urgent_open,
  (
    COUNT(DISTINCT a.asset_id) FILTER (WHERE a.status <> 'working') +
    COUNT(DISTINCT c.complaint_id) FILTER (WHERE c.status <> 'closed')
  )::int AS issues_total
FROM locations l
LEFT JOIN assets a ON a.location_id = l.location_id
LEFT JOIN complaints c ON c.location_id = l.location_id
GROUP BY l.district
ORDER BY issues_total DESC, l.district;`,
  },
  {
    id: 'technician_performance',
    title: 'Technician Workload & Cost Efficiency',
    category: 'JOIN + GROUP BY + AVG + SUM',
    summary: 'Tracks each field technician’s assigned tasks, completion percentage, total spend, and average cost per task.',
    chartLabel: 'technician',
    chartValue: 'assigned_tasks',
    sql: `SELECT
  u.username AS technician,
  COALESCE(d.name, 'Unassigned') AS department,
  COUNT(t.task_id)::int AS assigned_tasks,
  COUNT(t.task_id) FILTER (WHERE t.status = 'done')::int AS completed_tasks,
  ROUND(
    CASE WHEN COUNT(t.task_id) > 0
      THEN (COUNT(t.task_id) FILTER (WHERE t.status = 'done')::numeric / COUNT(t.task_id)) * 100
      ELSE 0 END,
    1
  ) AS completion_pct,
  COALESCE(SUM(t.cost), 0)::numeric(12,2) AS total_cost,
  COALESCE(ROUND(AVG(t.cost), 2), 0)::numeric(12,2) AS avg_task_cost
FROM users u
JOIN roles r ON r.role_id = u.role_id
LEFT JOIN departments d ON d.department_id = u.department_id
LEFT JOIN maintenance_tasks t ON t.technician_id = u.user_id
WHERE r.role_name = 'technician'
GROUP BY u.user_id, u.username, d.name
ORDER BY completed_tasks DESC, total_cost DESC;`,
  },
  {
    id: 'above_avg_cost_tasks',
    title: 'Maintenance Tasks Above City-Wide Average Cost',
    category: 'Scalar Subquery + Multi-Table JOIN',
    summary: 'Highlights expensive maintenance jobs whose cost exceeds the global average task cost.',
    chartLabel: 'task_label',
    chartValue: 'cost',
    sql: `SELECT
  'Task #' || t.task_id AS task_label,
  t.status,
  t.cost::numeric(12,2) AS cost,
  (SELECT ROUND(AVG(cost), 2) FROM maintenance_tasks)::numeric(12,2) AS city_avg_cost,
  COALESCE(a.name, '—') AS asset,
  COALESCE(c.title, '—') AS complaint,
  COALESCE(u.username, 'Unassigned') AS technician
FROM maintenance_tasks t
LEFT JOIN assets a ON a.asset_id = t.asset_id
LEFT JOIN complaints c ON c.complaint_id = t.complaint_id
LEFT JOIN users u ON u.user_id = t.technician_id
WHERE t.cost > (SELECT AVG(cost) FROM maintenance_tasks)
ORDER BY t.cost DESC, t.task_id;`,
  },
  {
    id: 'asset_health_by_type',
    title: 'City Asset Health by Infrastructure Category',
    category: 'GROUP BY + COUNT FILTER + Percentage',
    summary: 'Shows working, damaged, and under-repair counts plus operational health rate for every asset type.',
    chartLabel: 'asset_type',
    chartValue: 'health_pct',
    sql: `SELECT
  asset_type,
  COUNT(*)::int AS total_assets,
  COUNT(*) FILTER (WHERE status = 'working')::int AS working,
  COUNT(*) FILTER (WHERE status = 'under_repair')::int AS under_repair,
  COUNT(*) FILTER (WHERE status = 'damaged')::int AS damaged,
  ROUND((COUNT(*) FILTER (WHERE status = 'working')::numeric / COUNT(*)) * 100, 1) AS health_pct
FROM assets
GROUP BY asset_type
ORDER BY health_pct ASC, total_assets DESC;`,
  },
  {
    id: 'unscheduled_complaints',
    title: 'Active Complaints Without a Scheduled Task',
    category: 'Correlated NOT EXISTS Subquery + JOIN',
    summary: 'Finds open or in-progress resident complaints that still have zero maintenance tasks assigned.',
    chartLabel: 'priority',
    chartValue: 'complaint_id',
    sql: `SELECT
  c.complaint_id,
  c.title,
  c.priority,
  c.status,
  d.name AS department,
  l.district || ' — ' || l.street AS location,
  u.username AS reporter
FROM complaints c
JOIN departments d ON d.department_id = c.department_id
JOIN locations l ON l.location_id = c.location_id
JOIN users u ON u.user_id = c.user_id
WHERE c.status <> 'closed'
  AND NOT EXISTS (
    SELECT 1 FROM maintenance_tasks t WHERE t.complaint_id = c.complaint_id
  )
ORDER BY CASE c.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, c.created_at ASC;`,
  },
  {
    id: 'high_volume_departments',
    title: 'Departments Above Average Complaint Volume',
    category: 'GROUP BY + HAVING + Nested Subquery',
    summary: 'Identifies departments receiving more resident complaints than the city-wide department average.',
    chartLabel: 'department',
    chartValue: 'complaint_count',
    sql: `SELECT
  d.name AS department,
  COUNT(c.complaint_id)::int AS complaint_count,
  COUNT(c.complaint_id) FILTER (WHERE c.priority = 'high')::int AS high_priority_count,
  ROUND(
    (SELECT AVG(cnt) FROM (
      SELECT COUNT(c2.complaint_id) AS cnt
      FROM departments d2
      LEFT JOIN complaints c2 ON c2.department_id = d2.department_id
      GROUP BY d2.department_id
    ) sub),
    2
  ) AS avg_dept_complaints
FROM departments d
LEFT JOIN complaints c ON c.department_id = d.department_id
GROUP BY d.department_id, d.name
HAVING COUNT(c.complaint_id) >= (
  SELECT AVG(cnt) FROM (
    SELECT COUNT(c2.complaint_id) AS cnt
    FROM departments d2
    LEFT JOIN complaints c2 ON c2.department_id = d2.department_id
    GROUP BY d2.department_id
  ) sub
)
ORDER BY complaint_count DESC, d.name;`,
  },
];

router.get('/queries', (_req, res) => {
  res.json(
    ANALYTICAL_QUERIES.map(({ id, title, category, summary, chartLabel, chartValue, sql }) => ({
      id,
      title,
      category,
      summary,
      chartLabel,
      chartValue,
      sql,
    }))
  );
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
