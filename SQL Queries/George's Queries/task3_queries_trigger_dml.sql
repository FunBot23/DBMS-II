-- ============================================================================
-- CMPE 344 - Smart City Management System
-- Task 3: SQL Queries (Q5, Q6), Trigger (B3), and DML Operations
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Q5: Assets that have never had a completed maintenance task (NOT EXISTS)
-- ----------------------------------------------------------------------------
SELECT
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
      AND LOWER(mt.status) = 'completed'
)
ORDER BY a.asset_id;

-- ----------------------------------------------------------------------------
-- Q6: Districts with more complaints than the city-wide average (HAVING)
-- ----------------------------------------------------------------------------
SELECT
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
ORDER BY total_complaints DESC, l.district;

-- ----------------------------------------------------------------------------
-- B3 (Trigger): Automatically refresh departments.updated_at before updates
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION refresh_department_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_refresh_department_updated_at ON departments;

CREATE TRIGGER trg_refresh_department_updated_at
BEFORE UPDATE ON departments
FOR EACH ROW
EXECUTE FUNCTION refresh_department_updated_at();

-- ----------------------------------------------------------------------------
-- DML Operations: Maintenance Tasks & Locations Updates
-- ----------------------------------------------------------------------------
-- 1. Move a demo maintenance task to 'in_progress' and update its cost
UPDATE maintenance_tasks
SET status = 'in_progress',
    cost = 125.00
WHERE task_id = 1;

-- 2. Rename a demo street in the locations table
UPDATE locations
SET street = 'Hamitkoy Main Street'
WHERE location_id = 1;