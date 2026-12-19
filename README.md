# Smart City Operations Desk (CMPE344 — DBMS II)

Node + Express + HTML/CSS/JS web interface connected to the team Supabase PostgreSQL database.

- **Live App:** https://smart-city-interface.onrender.com
- **Repository:** https://github.com/FunBot23/DBMS-II

## Quick Start

```powershell
Copy-Item .env.example .env   # set PGPASSWORD
npm install
npm run db:check              # verify Supabase tables
npm run dev                   # open http://localhost:3000
```

## Database Tables Covered (7 Tables)

- `roles` — Role groups (`admin`, `employee`, `technician`, `citizen`)
- `users` — Authenticated accounts (bcrypt hashes)
- `departments` — Municipal departments and budgets
- `locations` — City districts and streets
- `assets` — Street lights, traffic lights, waste bins, water pipes, park equipment
- `complaints` — Resident complaints linked to reporter, location, and department
- `maintenance_tasks` — Field repairs linked to complaints/assets and assigned technicians

## Entity Relationship Diagram (ERD)

![Smart City Management System — Entity Relationship Diagram](ERD/er_diagram.png)

## Relational Model

![Smart City Management System — Relational Model](ERD/relational_model.jpg)

## Interface Screens (8 Views)

1. **Sign In & Citizen Registration** (`public/index.html`, `src/routes/auth.js`)
2. **Operations Overview** — Live KPIs, urgent open complaints, and faulty assets
3. **Complaints** — Search/filter + Insert/Update/Delete (`complaints`)
4. **Maintenance Tasks** — Filter + Insert/Update/Delete (`maintenance_tasks`)
5. **City Assets** — Search/filter + Insert/Update/Delete (`assets`)
6. **Departments & Locations** — Dual-tab Insert/Update/Delete (`departments`, `locations`)
7. **Users & Roles** — Dual-tab Insert/Update/Delete (`users`, `roles`, admin-scoped)
8. **Analytics & PL/SQL Lab** — 8 team management SQL queries (`Q1–Q8`) + live PL/pgSQL routine/trigger inspector

## Repository Structure

- `ERD/` — Entity Relationship Diagram (`er_diagram.png`) and Relational Model (`relational_model.jpg`)
- `SQL Queries/` — Team SQL scripts grouped by member:
  - `Christabel's Queries + DDL,DML/` — Schema DDL (`DDL_table_creation.sql`), seed DML (`DML_seed_data.sql`), demo DML (`DML_2.sql`), Q3–Q4, and B2 (`assign_technician`)
  - `Romina's Queries/` — Q1–Q2, B1 (`open_complaints_for_department`), role demo DML, and Supabase screenshots
  - `Victor's queries/` — Q5–Q7, B3 (`trg_refresh_department_updated_at`), B4 (`trg_auto_close_complaint`), and demo DML
  - `Armin's Queries/` — Q8, B5 (`trg_validate_task_technician`), B6 (`asset_total_cost`), and demo DML
- `screenshots/` — Live UI, code, and test screenshots used in the final report
- `src/` — Express server, Supabase PostgreSQL pool (`db.js`), auth/session helpers, and API routes (`auth.js`, `crud.js`, `analytics.js`)
- `public/` — Web interface (`index.html`, `app.js`, `styles.css`)
- `test/` — Automated Node test suite (`core.test.js`)

## Cloud Deployment ($0/month)

- **Render (Live):** https://smart-city-interface.onrender.com — deployed from this repository using `render.yaml` with `DATABASE_URL` pointing to Supabase PostgreSQL and `/api/ping` as the health check.
