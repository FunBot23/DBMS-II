-- =====================================================================
-- DEMO LOGINS (passwords are hashed with bcrypt in the database; the
-- plain text below exists only in this script -- never reuse real ones):
--   admin_sara                  / Admin@2026
--   emp_miles, emp_elif        / Employee@2026
--   tech_carter, tech_deniz,
--   tech_bruce, tech_sophie,
--   tech_miles                  / Tech@2026
--   citizen_ava, citizen_ollie,
--   citizen_zuri              / Citizen@2026
-- =====================================================================

-- pgcrypto provides crypt() / gen_salt() for password hashing.
-- (Supabase keeps extensions in the "extensions" schema.)
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Optional: wipe all rows and restart IDs before re-loading
-- TRUNCATE maintenance_tasks, complaints, assets, locations,
--          users, departments, roles RESTART IDENTITY CASCADE;

-- ---------------------------------------------------------------------
-- 1. ROLES (4 rows)
-- ---------------------------------------------------------------------
INSERT INTO roles (role_name, description) VALUES
    ('admin',      'Manages the system, user accounts and all data'),
    ('employee',   'City staff who prepare items and have full access to operational data'),
    ('technician', 'Field staff who carry out maintenance tasks'),
    ('citizen',    'Residents who submit and track complaints');

-- ---------------------------------------------------------------------
-- 2. DEPARTMENTS (5 rows)
-- ---------------------------------------------------------------------
INSERT INTO departments (name, budget, phone) VALUES
    ('Public Works',        250000.00, '555-0101'),
    ('Traffic & Transport', 180000.00, '555-0102'),
    ('Waste Management',    120000.00, '555-0103'),
    ('Water & Sewage',      300000.00, '555-0104'),
    ('Parks & Recreation',   90000.00, '555-0105');

-- ---------------------------------------------------------------------
-- 3. USERS (11 rows) -- passwords hashed with bcrypt, one salt per row
-- ---------------------------------------------------------------------
INSERT INTO users (username, password_hash, email, role_id, department_id)
SELECT v.username,
       extensions.crypt(v.pw, extensions.gen_salt('bf')),
       v.email,
       r.role_id,
       d.department_id
FROM (VALUES
    ('admin_sara',    'Admin@2026',    'sara.admin@smartcity.com',    'admin',      NULL),
    ('emp_morgan',    'Employee@2026', 'morgan.emp@smartcity.com',    'employee',   'Public Works'),
    ('emp_elif',      'Employee@2026', 'elif.emp@smartcity.com',      'employee',   'Traffic & Transport'),
    ('tech_carter',      'Tech@2026',     'carter.tech@smartcity.com',      'technician', 'Public Works'),
    ('tech_deniz',    'Tech@2026',     'deniz.tech@smartcity.com',    'technician', 'Traffic & Transport'),
    ('tech_bruce',    'Tech@2026',     'bruce.tech@smartcity.com',    'technician', 'Water & Sewage'),
    ('tech_sophie',    'Tech@2026',     'sophie.tech@smartcity.com',    'technician', 'Waste Management'),
    ('tech_miles',    'Tech@2026',     'miles.tech@smartcity.com',    'technician', 'Parks & Recreation'),
    ('citizen_ava',  'Citizen@2026',  'ava.citizen@mail.com',       'citizen',    NULL),
    ('citizen_ollie',  'Citizen@2026',  'ollie.citizen@mail.com',       'citizen',    NULL),
    ('citizen_zuri','Citizen@2026',  'zuri.citizen@mail.com',     'citizen',    NULL)
) AS v(username, pw, email, role_name, dept_name)
JOIN roles r             ON r.role_name = v.role_name
LEFT JOIN departments d  ON d.name = v.dept_name;

-- ---------------------------------------------------------------------
-- 4. LOCATIONS (8 rows)
-- ---------------------------------------------------------------------
INSERT INTO locations (district, street, description) VALUES
    ('Central',     'Republic Avenue',    'Main commercial boulevard'),
    ('Central',     'Clock Tower Square', 'Central square with the bus interchange'),
    ('Harbor',      'Harbor Road',        'Waterfront road along the marina'),
    ('Harbor',      'Fisherman Quay',     'Fish market and promenade'),
    ('Old Town',    'Stone Bridge Street','Historic pedestrian street'),
    ('University',  'Campus Boulevard',   'Main road past the university gates'),
    ('Green Hills', 'Pine Park Lane',     'Residential street beside the city park'),
    ('Industrial',  'Foundry Road',       'Light-industry zone and depots');

-- ---------------------------------------------------------------------
-- 5. ASSETS (12 rows)
-- ---------------------------------------------------------------------
INSERT INTO assets (department_id, location_id, name, asset_type, status, installed_on)
SELECT d.department_id, l.location_id, v.name, v.asset_type, v.status, v.installed_on::date
FROM (VALUES
    ('Public Works',        'Republic Avenue',     'Streetlight RA-01',          'street_light',   'damaged',      '2019-05-14'),
    ('Public Works',        'Republic Avenue',     'Streetlight RA-02',          'street_light',   'working',      '2019-05-14'),
    ('Public Works',        'Campus Boulevard',    'Streetlight CB-01',          'street_light',   'working',      '2021-09-01'),
    ('Public Works',        'Stone Bridge Street', 'Streetlight SB-02',          'street_light',   'working',      '2017-02-09'),
    ('Traffic & Transport', 'Clock Tower Square',  'Traffic Light CT-01',        'traffic_light',  'under_repair', '2018-03-20'),
    ('Traffic & Transport', 'Campus Boulevard',    'Traffic Light CB-02',        'traffic_light',  'working',      '2022-01-10'),
    ('Waste Management',    'Harbor Road',         'Waste Bin HR-01',            'waste_bin',      'damaged',      '2023-06-05'),
    ('Waste Management',    'Fisherman Quay',      'Waste Bin FQ-01',            'waste_bin',      'working',      '2023-06-05'),
    ('Water & Sewage',      'Stone Bridge Street', 'Water Pipe SB-01',           'water_pipe',     'under_repair', '2008-11-30'),
    ('Water & Sewage',      'Foundry Road',        'Water Pipe FR-01',           'water_pipe',     'working',      '2012-04-18'),
    ('Parks & Recreation',  'Pine Park Lane',      'Playground Swing Set PP-01', 'park_equipment', 'damaged',      '2020-07-22'),
    ('Parks & Recreation',  'Pine Park Lane',      'Park Bench PP-02',           'park_equipment', 'working',      '2020-07-22')
) AS v(dept_name, street, name, asset_type, status, installed_on)
JOIN departments d ON d.name   = v.dept_name
JOIN locations   l ON l.street = v.street;

-- ---------------------------------------------------------------------
-- 6. COMPLAINTS (12 rows) -- all filed by citizens
-- ---------------------------------------------------------------------
INSERT INTO complaints (user_id, location_id, department_id, title, description, status, priority, created_at)
SELECT u.user_id, l.location_id, d.department_id,
       v.title, v.description, v.status, v.priority, v.created_at::timestamp
FROM (VALUES
    ('citizen_ava',   'Republic Avenue',     'Public Works',        'Streetlight out on Republic Avenue',          'The light near number 14 has been dark for three nights.',     'in_progress', 'high',   '2026-11-18 19:40'),
    ('citizen_ollie',   'Clock Tower Square',  'Traffic & Transport', 'Traffic light stuck on red',                  'The light at the square stays red in all directions.',         'in_progress', 'high',   '2026-11-20 08:05'),
    ('citizen_zuri', 'Harbor Road',         'Waste Management',    'Overflowing waste bin at the harbor',         'The bin is cracked and overflowing near the marina.',          'open',        'medium', '2026-11-24 10:30'),
    ('citizen_ava',   'Stone Bridge Street', 'Water & Sewage',      'Water leak on Stone Bridge Street',           'Water pools on the pavement every morning.',                   'in_progress', 'high',   '2026-11-10 07:50'),
    ('citizen_ollie',   'Pine Park Lane',      'Parks & Recreation',  'Broken swing in the park',                    'The chain on the left swing has snapped.',                     'open',        'medium', '2026-11-22 16:20'),
    ('citizen_zuri', 'Campus Boulevard',    'Public Works',        'Flickering streetlight near campus',          'The light flickers after dark.',                               'closed',      'low',    '2026-10-05 20:10'),
    ('citizen_ava',   'Campus Boulevard',    'Traffic & Transport', 'Pedestrian signal too short',                 'Crossing time is too short for students.',                     'closed',      'medium', '2026-09-28 12:00'),
    ('citizen_ollie',   'Fisherman Quay',      'Waste Management',    'Bin not emptied for a week',                  'Collection was missed on the quay.',                           'closed',      'low',    '2026-10-12 09:00'),
    ('citizen_zuri', 'Foundry Road',        'Water & Sewage',      'Low water pressure in the industrial zone',   'Factories report weak pressure since Monday.',                 'closed',      'high',   '2026-10-20 11:15'),
    ('citizen_ava',   'Republic Avenue',     'Public Works',        'Second streetlight dim on Republic Avenue',   'The next light along is much dimmer than usual.',              'open',        'low',    '2026-11-26 21:00'),
    ('citizen_ollie',   'Stone Bridge Street', 'Public Works',        'Broken lamp on historic street',              'The glass of the lamp is shattered.',                          'closed',      'medium', '2026-10-30 18:30'),
    ('citizen_zuri', 'Pine Park Lane',      'Parks & Recreation',  'Bench slats loose',                           'Several slats on the park bench are loose.',                   'closed',      'low',    '2026-10-15 14:00')
) AS v(username, street, dept_name, title, description, status, priority, created_at)
JOIN users       u ON u.username = v.username
JOIN locations   l ON l.street   = v.street
JOIN departments d ON d.name     = v.dept_name;

-- ---------------------------------------------------------------------
-- 7. MAINTENANCE_TASKS (14 rows)
--   * complaint-linked repairs
--   * one complaint with two tasks (inspection + repair)
--   * one asset-only preventive task (complaint_id stays NULL)
--   * one task not yet assigned to a technician (technician_id NULL)
-- ---------------------------------------------------------------------
INSERT INTO maintenance_tasks (complaint_id, asset_id, technician_id, scheduled_date, status, cost)
SELECT c.complaint_id, a.asset_id, t.user_id, v.scheduled_date::date, v.status, v.cost::numeric
FROM (VALUES
    ('Streetlight out on Republic Avenue',         'Streetlight RA-01',          'tech_carter',   '2026-11-27', 'in_progress',   85.00),
    ('Traffic light stuck on red',                 'Traffic Light CT-01',        'tech_deniz', '2026-11-21', 'in_progress',  640.00),
    ('Overflowing waste bin at the harbor',        'Waste Bin HR-01',            'tech_sophie', '2026-11-30', 'pending',        0.00),
    ('Water leak on Stone Bridge Street',          'Water Pipe SB-01',           'tech_bruce', '2026-11-12', 'done',         350.00),
    ('Water leak on Stone Bridge Street',          'Water Pipe SB-01',           'tech_bruce', '2026-11-20', 'in_progress', 2100.00),
    ('Broken swing in the park',                   'Playground Swing Set PP-01', NULL,         '2026-12-05', 'pending',        0.00),
    ('Flickering streetlight near campus',         'Streetlight CB-01',          'tech_carter',   '2026-10-07', 'done',         120.00),
    ('Pedestrian signal too short',                'Traffic Light CB-02',        'tech_deniz', '2026-10-01', 'done',         310.00),
    ('Bin not emptied for a week',                 'Waste Bin FQ-01',            'tech_sophie', '2026-10-13', 'done',          45.00),
    ('Low water pressure in the industrial zone',  'Water Pipe FR-01',           'tech_bruce', '2026-10-21', 'done',        1250.00),
    ('Second streetlight dim on Republic Avenue',  'Streetlight RA-02',          'tech_carter',   '2026-12-03', 'pending',        0.00),
    ('Broken lamp on historic street',             'Streetlight SB-02',          'tech_carter',   '2026-11-02', 'done',         175.50),
    ('Bench slats loose',                          'Park Bench PP-02',           'tech_miles', '2026-10-16', 'done',          60.00),
    (NULL,                                         'Water Pipe FR-01',           'tech_bruce', '2026-12-08', 'pending',       200.00)
) AS v(complaint_title, asset_name, technician, scheduled_date, status, cost)
LEFT JOIN complaints c ON c.title    = v.complaint_title
JOIN      assets     a ON a.name     = v.asset_name
LEFT JOIN users      t ON t.username = v.technician;

-- ---------------------------------------------------------------------
-- Quick sanity checks (run these after loading)
-- Expected counts: roles 4, departments 5, users 11, locations 8,
--                  assets 12, complaints 12, maintenance_tasks 14
-- ---------------------------------------------------------------------
SELECT 'roles' AS tbl, count(*) FROM roles
UNION ALL SELECT 'departments',       count(*) FROM departments
UNION ALL SELECT 'users',             count(*) FROM users
UNION ALL SELECT 'locations',         count(*) FROM locations
UNION ALL SELECT 'assets',            count(*) FROM assets
UNION ALL SELECT 'complaints',        count(*) FROM complaints
UNION ALL SELECT 'maintenance_tasks', count(*) FROM maintenance_tasks;

-- Login check: this is the pattern your app will use to authenticate.
-- password_ok should be true for the right password and false otherwise.
SELECT username,
       (password_hash = extensions.crypt('Admin@2026', password_hash)) AS password_ok
FROM users
WHERE username = 'admin_sara';