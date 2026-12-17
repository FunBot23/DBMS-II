-- Run the whole script together. ROLLBACK leaves no example role behind.
BEGIN;
CREATE TEMP TABLE romina_demo_role_id (role_id integer) ON COMMIT DROP;
WITH new_role AS (
  INSERT INTO roles (role_name, description)
  VALUES ('demo_' || substr(md5(random()::text), 1, 20), 'Temporary role for SQL demonstration')
  RETURNING role_id
)
INSERT INTO romina_demo_role_id SELECT role_id FROM new_role;
SELECT 'Before update' AS step, r.* FROM roles r JOIN romina_demo_role_id d USING (role_id);
UPDATE roles SET description = 'Updated demo role description'
WHERE role_id = (SELECT role_id FROM romina_demo_role_id) RETURNING *;
DELETE FROM roles WHERE role_id = (SELECT role_id FROM romina_demo_role_id) RETURNING *;
ROLLBACK;
