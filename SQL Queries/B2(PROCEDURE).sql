CREATE OR REPLACE PROCEDURE assign_technician(p_task_id INTEGER, p_user_id INTEGER)
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1
                   FROM users u
                   JOIN roles r USING (role_id)
                   WHERE u.user_id = p_user_id AND r.role_name = 'technician') THEN
        RAISE EXCEPTION 'User % is not a technician', p_user_id;
    END IF;

    UPDATE maintenance_tasks
    SET technician_id = p_user_id, status = 'in_progress'
    WHERE task_id = p_task_id AND status <> 'done';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task % does not exist or is already done', p_task_id;
    END IF;
END;
$$;