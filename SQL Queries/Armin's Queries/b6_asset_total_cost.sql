-- B6: Total recorded cost of completed maintenance tasks for one asset.
-- Returns 0 when the asset has no completed tasks.

CREATE OR REPLACE FUNCTION public.asset_total_cost(p_asset_id integer)
RETURNS numeric(12, 2)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_total numeric(12, 2);
BEGIN
  SELECT COALESCE(SUM(t.cost), 0)::numeric(12, 2)
  INTO v_total
  FROM public.maintenance_tasks AS t
  WHERE t.asset_id = p_asset_id
    AND t.status = 'done';

  RETURN v_total;
END;
$$;
