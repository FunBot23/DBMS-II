# Smart City Operations Desk (CMPE344 — DBMS II)

Express + Vanilla HTML/CSS/JS web interface connected to the team Supabase PostgreSQL database.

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

## Interface Screens (8 Views)

1. **Sign In & Citizen Registration** (`public/index.html`, `src/routes/auth.js`)
2. **Operations Overview** — Live KPIs, urgent open complaints, and faulty assets
3. **Complaints** — Search/filter + Insert/Update/Delete (`complaints`)
4. **Maintenance Tasks** — Filter + Insert/Update/Delete (`maintenance_tasks`)
5. **City Assets** — Search/filter + Insert/Update/Delete (`assets`)
6. **Departments & Locations** — Dual-tab Insert/Update/Delete (`departments`, `locations`)
7. **Users & Roles** — Dual-tab Insert/Update/Delete (`users`, `roles`, admin-scoped)
8. **Analytics & PL/SQL Lab** — 7 management SQL queries + live PL/pgSQL routine/trigger inspector

## Cloud Deployment ($0/month)

- **Render:** Connect this GitHub repo using `render.yaml`, then set `DATABASE_URL` (your Supabase connection string).
- **Vercel:** Import this GitHub repo (`vercel.json` routes `/api/*` to `api/index.js` and serves `public/`), then set `DATABASE_URL` and `SESSION_SECRET`.
