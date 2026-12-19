-- =============================================================================
-- Member 4 (George) — Reporting Query (Read)
-- Q7: Full 6-Table Complaint Report
-- =============================================================================
-- Purpose:
--   Produces a complete operational complaint report joining 6 table references:
--     1. complaints        (c)       — complaint details, status, priority
--     2. users             (citizen) — citizen who reported the complaint
--     3. locations         (l)       — district and street
--     4. departments       (d)       — responsible municipal department
--     5. maintenance_tasks (t)       — linked repair task (LEFT JOIN keeps complaints without tasks)
--     6. users             (tech)    — assigned technician (LEFT JOIN keeps unassigned tasks)
--
-- SQL Concepts Demonstrated:
--   Multi-table INNER JOIN, LEFT JOIN, self-join on users (citizen vs. technician),
--   COALESCE for unassigned tasks, ORDER BY.
-- =============================================================================

SELECT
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
ORDER BY c.complaint_id ASC, t.task_id ASC;
