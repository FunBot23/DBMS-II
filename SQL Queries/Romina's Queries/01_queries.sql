-- Q1: count non-closed complaints by district, including districts with none.
SELECT l.district, COUNT(c.complaint_id) AS open_complaints
FROM locations l LEFT JOIN complaints c
  ON c.location_id = l.location_id AND c.status <> 'closed'
GROUP BY l.district ORDER BY open_complaints DESC, l.district;

-- Q2: completed repair costs by asset type; tasks without an asset are excluded.
SELECT a.asset_type, COUNT(t.task_id) AS completed_tasks,
       ROUND(AVG(t.cost), 2) AS average_repair_cost,
       ROUND(SUM(t.cost), 2) AS total_repair_cost
FROM assets a JOIN maintenance_tasks t ON t.asset_id = a.asset_id
WHERE t.status = 'done'
GROUP BY a.asset_type ORDER BY total_repair_cost DESC, a.asset_type;
