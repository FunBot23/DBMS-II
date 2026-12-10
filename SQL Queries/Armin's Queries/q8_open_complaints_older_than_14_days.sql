-- Q8: Open complaints submitted more than 14 days ago, oldest first.
-- Uses the current date and time minus a 14-day interval as the cutoff.
SELECT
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
ORDER BY c.created_at ASC, c.complaint_id;
