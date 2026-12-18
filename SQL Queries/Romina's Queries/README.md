# Romina - assignment 1

These files use the table names in the team's JavaScript project and have been verified against the shared Supabase database (see `screenshots/` and the project report).

1. `01_queries.sql`: Q1 counts non-closed complaints per district. Q2 calculates average and total repair costs for completed tasks by asset type; tasks without an asset are excluded.
2. `02_function.sql`: B1 counts non-closed complaints for a selected department. An unknown ID or a department with no open complaints returns zero.
3. `03_role_demo.sql`: creates a temporary example role, updates its description and deletes it. Run the entire file together; ROLLBACK means it leaves no permanent changes.

## Steps

1. Tell your group you are doing assignment 1.
2. In Supabase SQL Editor, run the queries in `01_queries.sql` and capture the actual results. Q2 may be empty if no completed tasks are linked to assets.
3. Coordinate with the team before running `02_function.sql`: it creates a function in the shared database and would replace an existing function with the same name and argument types.
4. Test the function with `SELECT public.open_complaints_for_department(1);`, replacing 1 with a real department ID. To find one, run `SELECT department_id, name FROM departments;`.
5. Run the complete `03_role_demo.sql` script and capture the update and delete results. If the editor displays only the final statement, demonstrate the intermediate statements with the team in a test environment.
6. Send the SQL files and real results to the teammate preparing the report. The queries use shared example complaints and tasks; this package does not add permanent complaint or task records.

## Explanation for presentation

My first query counts non-closed complaints by district so the city can see where problems are concentrated. My second query calculates average and total completed repair costs for each asset type. My function returns the number of non-closed complaints for a chosen department. I also demonstrated updating and deleting a temporary example role.
