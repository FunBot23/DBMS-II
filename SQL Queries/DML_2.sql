INSERT INTO departments (name, budget, phone)
VALUES ('Energy management Department', 1000.00, '555-0199')
RETURNING *;

-- UPDATE (10% budget increase and a new phone number)
UPDATE departments
SET budget = budget * 1.10,
    phone  = '555-0198'
WHERE name = 'Energy management Department'
RETURNING *;

-- DELETE
DELETE FROM departments
WHERE name = 'Energy management Department'
RETURNING *;