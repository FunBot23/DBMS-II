-- B5: Reject a maintenance task assignment unless the selected user is a technician.
-- A NULL technician_id is allowed so a task can remain unassigned.

CREATE OR REPLACE FUNCTION public.validate_task_technician()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.technician_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.users AS u
    JOIN public.roles AS r ON r.role_id = u.role_id
    WHERE u.user_id = NEW.technician_id
      AND r.role_name = 'technician'
  ) THEN
    RAISE EXCEPTION 'User ID % must have the technician role', NEW.technician_id
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_task_technician ON public.maintenance_tasks;

CREATE TRIGGER trg_validate_task_technician
BEFORE INSERT OR UPDATE OF technician_id ON public.maintenance_tasks
FOR EACH ROW
EXECUTE FUNCTION public.validate_task_technician();
