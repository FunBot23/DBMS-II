-- B1: count non-closed complaints for a department.
-- Coordinate with the team before creating this function in the shared database.
CREATE OR REPLACE FUNCTION public.open_complaints_for_department(dept_id integer)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE complaint_count bigint;
BEGIN
  SELECT COUNT(*) INTO complaint_count FROM public.complaints c
  WHERE c.department_id = dept_id AND c.status <> 'closed';
  RETURN complaint_count;
END;
$$;
-- Test with a real department ID: SELECT public.open_complaints_for_department(1);
