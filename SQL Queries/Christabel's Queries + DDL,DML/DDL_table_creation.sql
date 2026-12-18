-- =====================================================================
-- Run in: Supabase Dashboard > SQL Editor > New query
-- Creation order: roles, departments, users, locations, assets,
-- complaints, maintenance_tasks  (parents before children)
-- =====================================================================

-- Optional clean slate while developing (uncomment to reset everything)
-- DROP TABLE IF EXISTS maintenance_tasks, complaints, assets, locations,
--                      users, departments, roles CASCADE;

-- ---------------------------------------------------------------------
-- 1. ROLES
-- ---------------------------------------------------------------------
CREATE TABLE roles (
    role_id      SERIAL PRIMARY KEY,
    role_name    VARCHAR(30) NOT NULL UNIQUE,
    description  VARCHAR(200)
);

-- ---------------------------------------------------------------------
-- 2. DEPARTMENTS
-- ---------------------------------------------------------------------
CREATE TABLE departments (
    department_id  SERIAL PRIMARY KEY,
    name           VARCHAR(80)   NOT NULL UNIQUE
                   CHECK (btrim(name) <> ''),
    budget         NUMERIC(12,2) NOT NULL DEFAULT 0
                   CHECK (budget >= 0),
    phone          VARCHAR(20),
    created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 3. USERS  (login table)
-- ---------------------------------------------------------------------
CREATE TABLE users (
    user_id        SERIAL PRIMARY KEY,
    username       VARCHAR(50)  NOT NULL UNIQUE,
    password_hash  VARCHAR(255) NOT NULL,
    email          VARCHAR(120) NOT NULL UNIQUE,
    role_id        INTEGER      NOT NULL
                   REFERENCES roles(role_id)
                   ON UPDATE CASCADE ON DELETE RESTRICT,
    department_id  INTEGER
                   REFERENCES departments(department_id)
                   ON UPDATE CASCADE ON DELETE SET NULL,
    created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 4. LOCATIONS
-- ---------------------------------------------------------------------
CREATE TABLE locations (
    location_id  SERIAL PRIMARY KEY,
    district     VARCHAR(80)  NOT NULL,
    street       VARCHAR(120) NOT NULL,
    description  VARCHAR(200)
);

-- ---------------------------------------------------------------------
-- 5. ASSETS
-- ---------------------------------------------------------------------
CREATE TABLE assets (
    asset_id       SERIAL PRIMARY KEY,
    department_id  INTEGER      NOT NULL
                   REFERENCES departments(department_id)
                   ON UPDATE CASCADE ON DELETE RESTRICT,
    location_id    INTEGER      NOT NULL
                   REFERENCES locations(location_id)
                   ON UPDATE CASCADE ON DELETE RESTRICT,
    name           VARCHAR(100) NOT NULL
                   CHECK (btrim(name) <> ''),
    asset_type     VARCHAR(30)  NOT NULL
                   CHECK (asset_type IN ('street_light','traffic_light',
                                         'waste_bin','water_pipe','park_equipment')),
    status         VARCHAR(20)  NOT NULL DEFAULT 'working'
                   CHECK (status IN ('working','damaged','under_repair')),
    installed_on   DATE         NOT NULL DEFAULT CURRENT_DATE
);

-- ---------------------------------------------------------------------
-- 6. COMPLAINTS
-- ---------------------------------------------------------------------
CREATE TABLE complaints (
    complaint_id   SERIAL PRIMARY KEY,
    user_id        INTEGER      NOT NULL
                   REFERENCES users(user_id)
                   ON UPDATE CASCADE ON DELETE RESTRICT,
    location_id    INTEGER      NOT NULL
                   REFERENCES locations(location_id)
                   ON UPDATE CASCADE ON DELETE RESTRICT,
    department_id  INTEGER      NOT NULL
                   REFERENCES departments(department_id)
                   ON UPDATE CASCADE ON DELETE RESTRICT,
    title          VARCHAR(120) NOT NULL,
    description    TEXT,
    status         VARCHAR(20)  NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','in_progress','closed')),
    priority       VARCHAR(10)  NOT NULL DEFAULT 'medium'
                   CHECK (priority IN ('low','medium','high')),
    created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 7. MAINTENANCE_TASKS
-- A task must be linked to a complaint, an asset, or both.
-- complaint_id / asset_id use RESTRICT (not SET NULL)
-- When a complaint is deleted, its tasks are deleted along with it, so no task is ever left with both links empty.
-- ---------------------------------------------------------------------
CREATE TABLE maintenance_tasks (
    task_id         SERIAL PRIMARY KEY,
    complaint_id    INTEGER
                    REFERENCES complaints(complaint_id)
                    ON UPDATE CASCADE ON DELETE CASCADE,
    asset_id        INTEGER
                    REFERENCES assets(asset_id)
                    ON UPDATE CASCADE ON DELETE RESTRICT,
    technician_id   INTEGER
                    REFERENCES users(user_id)
                    ON UPDATE CASCADE ON DELETE SET NULL,
    scheduled_date  DATE,
    status          VARCHAR(20)   NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','in_progress','done')),
    cost            NUMERIC(10,2) NOT NULL DEFAULT 0
                    CHECK (cost >= 0),
    CONSTRAINT chk_task_has_target
        CHECK (complaint_id IS NOT NULL OR asset_id IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- Optional: indexes on foreign keys you will join on most
-- ---------------------------------------------------------------------
CREATE INDEX idx_users_role        ON users(role_id);
CREATE INDEX idx_users_dept        ON users(department_id);
CREATE INDEX idx_assets_dept       ON assets(department_id);
CREATE INDEX idx_assets_location   ON assets(location_id);
CREATE INDEX idx_complaints_user   ON complaints(user_id);
CREATE INDEX idx_complaints_loc    ON complaints(location_id);
CREATE INDEX idx_complaints_dept   ON complaints(department_id);
CREATE INDEX idx_tasks_complaint   ON maintenance_tasks(complaint_id);
CREATE INDEX idx_tasks_asset       ON maintenance_tasks(asset_id);
CREATE INDEX idx_tasks_technician  ON maintenance_tasks(technician_id);

-- ---------------------------------------------------------------------
-- Security: Row Level Security on every table (remove this block if you
-- decide not to use it). With RLS on and no policies, the public Data API
-- returns no rows; the SQL Editor is unaffected.
-- ---------------------------------------------------------------------
ALTER TABLE roles             ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments       ENABLE ROW LEVEL SECURITY;
ALTER TABLE users             ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets            ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints        ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_tasks ENABLE ROW LEVEL SECURITY;