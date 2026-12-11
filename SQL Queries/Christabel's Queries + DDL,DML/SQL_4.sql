SELECT d.name AS department,d.budget,
       (SELECT COUNT(*) FROM complaints c
        WHERE c.department_id = d.department_id) AS total_complaints,
       SUM(t.cost) AS total_maintenance_cost
FROM departments d
JOIN assets a ON a.department_id = d.department_id
JOIN maintenance_tasks t ON t.asset_id = a.asset_id
GROUP BY d.department_id, d.name, d.budget
ORDER BY total_maintenance_cost DESC;