SELECT u.username AS technician, d.name AS department, COUNT(*) AS open_tasks, COUNT(*) FILTER (WHERE t.status = 'pending') AS pending_tasks,
 COUNT(*) FILTER (WHERE t.status = 'in_progress') AS in_progress_tasks
FROM maintenance_tasks t
JOIN users u  ON u.user_id = t.technician_id
LEFT JOIN departments d ON d.department_id = u.department_id
WHERE t.status IN ('pending', 'in_progress')
GROUP BY u.username, d.name
HAVING COUNT(*) >= 2
ORDER BY open_tasks DESC, u.username;