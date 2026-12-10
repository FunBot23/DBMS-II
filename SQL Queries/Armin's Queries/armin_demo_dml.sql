-- Run the whole file in one session after installing B5 and B6.
-- The report at the end shows the test results. ROLLBACK removes the demo rows.
BEGIN;

CREATE TEMP TABLE armin_demo_results (
  step integer PRIMARY KEY,
  check_name text NOT NULL,
  result text NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  demo_suffix text := txid_current()::text;
  demo_username text := 'armin_demo_citizen_' || demo_suffix;
  citizen_role_id integer;
  technician_role_id integer;
  demo_department_id integer;
  demo_location_id integer;
  demo_citizen_id integer;
  demo_technician_id integer;
  demo_complaint_id integer;
  demo_asset_id integer;
  demo_zero_asset_id integer;
  demo_task_id integer;
  before_user text;
  after_user text;
  before_complaint text;
  after_complaint text;
  completed_total numeric;
  zero_total numeric;
BEGIN
  SELECT role_id INTO STRICT citizen_role_id FROM public.roles WHERE role_name = 'citizen';
  SELECT role_id INTO STRICT technician_role_id FROM public.roles WHERE role_name = 'technician';
  SELECT department_id INTO STRICT demo_department_id FROM public.departments WHERE name = 'Public Works';

  INSERT INTO public.locations (district, street)
  VALUES ('Armin Demo District', 'Armin Demo Street')
  RETURNING location_id INTO demo_location_id;

  -- SQL fixtures only. These placeholder hashes are not login credentials.
  INSERT INTO public.users (username, email, password_hash, role_id)
  VALUES (demo_username, demo_username || '@example.invalid', 'sql-fixture', citizen_role_id)
  RETURNING user_id INTO demo_citizen_id;

  INSERT INTO public.users (username, email, password_hash, role_id, department_id)
  VALUES ('armin_demo_tech_' || demo_suffix, 'armin_demo_tech_' || demo_suffix || '@example.invalid',
          'sql-fixture', technician_role_id, demo_department_id)
  RETURNING user_id INTO demo_technician_id;

  INSERT INTO public.complaints (user_id, location_id, department_id, title, status, priority)
  VALUES (demo_citizen_id, demo_location_id, demo_department_id, 'Armin demo: streetlight repair', 'open', 'medium')
  RETURNING complaint_id INTO demo_complaint_id;

  INSERT INTO public.assets (department_id, location_id, name, asset_type)
  VALUES (demo_department_id, demo_location_id, 'Armin Demo Streetlight', 'street_light')
  RETURNING asset_id INTO demo_asset_id;

  INSERT INTO public.assets (department_id, location_id, name, asset_type)
  VALUES (demo_department_id, demo_location_id, 'Armin Demo Spare Streetlight', 'street_light')
  RETURNING asset_id INTO demo_zero_asset_id;

  INSERT INTO public.maintenance_tasks (asset_id, technician_id, status, cost)
  VALUES (demo_asset_id, demo_technician_id, 'done', 40.50),
         (demo_asset_id, demo_technician_id, 'done', 19.50);

  INSERT INTO public.maintenance_tasks (asset_id, status, cost)
  VALUES (demo_asset_id, 'pending', 100.00)
  RETURNING task_id INTO demo_task_id;

  INSERT INTO armin_demo_results VALUES
    (1, 'B5 accepts a technician', 'Two completed tasks accepted'),
    (2, 'B5 accepts NULL', 'Pending task created without a technician');

  BEGIN
    INSERT INTO public.maintenance_tasks (asset_id, technician_id)
    VALUES (demo_asset_id, demo_citizen_id);
    RAISE EXCEPTION 'B5 check failed: INSERT accepted a citizen as technician';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> format('User ID %s must have the technician role', demo_citizen_id) THEN
      RAISE;
    END IF;
    INSERT INTO armin_demo_results VALUES (3, 'B5 rejects invalid INSERT', SQLERRM);
  END;

  BEGIN
    UPDATE public.maintenance_tasks SET technician_id = demo_citizen_id WHERE task_id = demo_task_id;
    RAISE EXCEPTION 'B5 check failed: UPDATE accepted a citizen as technician';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> format('User ID %s must have the technician role', demo_citizen_id) THEN
      RAISE;
    END IF;
    INSERT INTO armin_demo_results VALUES (4, 'B5 rejects invalid UPDATE', SQLERRM);
  END;

  UPDATE public.maintenance_tasks SET technician_id = demo_technician_id WHERE task_id = demo_task_id;
  INSERT INTO armin_demo_results VALUES (5, 'B5 accepts valid UPDATE', 'Pending task assigned to technician');

  SELECT public.asset_total_cost(demo_asset_id), public.asset_total_cost(demo_zero_asset_id)
  INTO completed_total, zero_total;
  IF completed_total IS DISTINCT FROM 60.00 OR zero_total IS DISTINCT FROM 0.00 THEN
    RAISE EXCEPTION 'B6 check failed: expected 60.00 and 0.00, received % and %', completed_total, zero_total;
  END IF;
  INSERT INTO armin_demo_results VALUES
    (6, 'B6 totals completed tasks', completed_total || ' (40.50 + 19.50, excludes pending 100.00)'),
    (7, 'B6 handles no completed tasks', zero_total::text);

  SELECT r.role_name || ' / ' || COALESCE(d.name, '(no department)') INTO STRICT before_user
  FROM public.users AS u
  JOIN public.roles AS r ON r.role_id = u.role_id
  LEFT JOIN public.departments AS d ON d.department_id = u.department_id
  WHERE u.user_id = demo_citizen_id;

  -- DML example 1: look up the new role and department with subqueries.
  UPDATE public.users
  SET role_id = (SELECT role_id FROM public.roles WHERE role_name = 'employee'),
      department_id = (SELECT department_id FROM public.departments WHERE name = 'Public Works')
  WHERE user_id = demo_citizen_id;

  SELECT r.role_name || ' / ' || d.name INTO STRICT after_user
  FROM public.users AS u
  JOIN public.roles AS r ON r.role_id = u.role_id
  JOIN public.departments AS d ON d.department_id = u.department_id
  WHERE u.user_id = demo_citizen_id;

  SELECT status || ' / ' || priority INTO STRICT before_complaint
  FROM public.complaints WHERE complaint_id = demo_complaint_id;

  -- DML example 2: move the demo complaint to in progress and high priority.
  UPDATE public.complaints
  SET status = 'in_progress', priority = 'high'
  WHERE complaint_id = demo_complaint_id
  RETURNING status || ' / ' || priority INTO STRICT after_complaint;

  IF after_user <> 'employee / Public Works' OR after_complaint <> 'in_progress / high' THEN
    RAISE EXCEPTION 'DML check failed: received % and %', after_user, after_complaint;
  END IF;

  INSERT INTO armin_demo_results VALUES
    (8, 'DML user update', before_user || ' → ' || after_user),
    (9, 'DML complaint update', before_complaint || ' → ' || after_complaint);
END;
$$;

SELECT step, check_name, result FROM armin_demo_results ORDER BY step;
ROLLBACK;
