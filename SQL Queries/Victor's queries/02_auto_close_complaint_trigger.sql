-- =============================================================================
-- Member 4 (George) — Database Automation (PL/pgSQL)
-- B4 (Trigger): Auto-Close a Complaint When All Its Maintenance Tasks Are Done
-- =============================================================================
-- Purpose:
--   Whenever a maintenance task linked to a complaint is inserted or updated
--   with status = 'done', checks whether any other task for that same complaint
--   is still not 'done'. If all tasks for the complaint are completed, the
--   parent complaint's status is automatically updated to 'closed'.
--
-- Objects Created (deployed on public schema):
--   - Function: public.auto_close_complaint()
--   - Trigger:  trg_auto_close_complaint ON public.maintenance_tasks
-- =============================================================================

CREATE OR REPLACE FUNCTION public.auto_close_complaint()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.complaint_id IS NOT NULL AND NEW.status = 'done' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.maintenance_tasks
      WHERE complaint_id = NEW.complaint_id
        AND status <> 'done'
    ) THEN
      UPDATE public.complaints
      SET status = 'closed'
      WHERE complaint_id = NEW.complaint_id
        AND status <> 'closed';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_close_complaint ON public.maintenance_tasks;

CREATE TRIGGER trg_auto_close_complaint
AFTER INSERT OR UPDATE OF status ON public.maintenance_tasks
FOR EACH ROW
EXECUTE FUNCTION public.auto_close_complaint();

-- =============================================================================
-- Safe Verification / Demo Block (rolls back so live data is not modified)
-- =============================================================================
-- Complaint #6 ('Water leak on Stone Bridge Street') has two tasks:
--   - Task #7 is already 'done'
--   - Task #6 is 'in_progress'
-- Updating Task #6 to 'done' completes all tasks for Complaint #6 and fires
-- trg_auto_close_complaint, automatically transitioning Complaint #6 to 'closed'.
--
-- BEGIN;
--
-- SELECT complaint_id, title, status AS status_before
-- FROM public.complaints
-- WHERE complaint_id = 6;
--
-- UPDATE public.maintenance_tasks
-- SET status = 'done'
-- WHERE task_id = 6;
--
-- SELECT complaint_id, title, status AS status_after
-- FROM public.complaints
-- WHERE complaint_id = 6;
--
-- ROLLBACK;
