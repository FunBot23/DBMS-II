-- =============================================================================
-- Member 4 (George) — Data Changes (DML Demo)
-- Table: assets — Mark a Demo Streetlight as 'under_repair'
-- =============================================================================
-- Purpose:
--   Demonstrates an UPDATE DML operation on public.assets by transitioning a
--   damaged streetlight ('Streetlight RA-01', asset_id = 2) to 'under_repair'.
-- =============================================================================

-- 1. Inspect the streetlight before the update
SELECT
  a.asset_id,
  a.name,
  a.asset_type,
  a.status AS status_before,
  d.name AS department_name,
  l.district,
  l.street
FROM public.assets a
INNER JOIN public.departments d ON d.department_id = a.department_id
INNER JOIN public.locations l ON l.location_id = a.location_id
WHERE a.asset_id = 2
  AND a.asset_type = 'street_light';

-- 2. Mark the demo streetlight as 'under_repair'
UPDATE public.assets
SET status = 'under_repair'
WHERE asset_id = 2
  AND asset_type = 'street_light'
RETURNING asset_id, name, asset_type, status, department_id, location_id;

-- 3. Verify the updated streetlight record
SELECT
  a.asset_id,
  a.name,
  a.asset_type,
  a.status AS status_after,
  d.name AS department_name,
  l.district,
  l.street
FROM public.assets a
INNER JOIN public.departments d ON d.department_id = a.department_id
INNER JOIN public.locations l ON l.location_id = a.location_id
WHERE a.asset_id = 2
  AND a.asset_type = 'street_light';

-- =============================================================================
-- Optional Reset (uncomment to restore Streetlight RA-01 back to 'damaged')
-- =============================================================================
-- UPDATE public.assets
-- SET status = 'damaged'
-- WHERE asset_id = 2
--   AND asset_type = 'street_light'
-- RETURNING asset_id, name, asset_type, status;
