-- company: departments, employees (with manager hierarchy), projects, salary history.
-- Deliberate edge cases: NULL dept (CEO, contractor), NULL email/bonus, salary ties,
-- a department with no employees (Legal), a project with NULL budget.

CREATE TABLE departments (
  dept_id    INTEGER PRIMARY KEY,
  dept_name  TEXT NOT NULL,
  location   TEXT
);

INSERT INTO departments (dept_id, dept_name, location) VALUES
  (1, 'Engineering', 'Bengaluru'),
  (2, 'Product',     'Bengaluru'),
  (3, 'Sales',       'Mumbai'),
  (4, 'Marketing',   'Mumbai'),
  (5, 'HR',          'Pune'),
  (6, 'Finance',     'Gurugram'),
  (7, 'Legal',       'Delhi');

CREATE TABLE employees (
  emp_id      INTEGER PRIMARY KEY,
  first_name  TEXT NOT NULL,
  last_name   TEXT NOT NULL,
  email       TEXT,
  gender      TEXT,
  dept_id     INTEGER REFERENCES departments(dept_id),
  manager_id  INTEGER REFERENCES employees(emp_id),
  job_title   TEXT,
  salary      INTEGER NOT NULL,
  bonus       INTEGER,
  hire_date   TEXT NOT NULL,   -- 'YYYY-MM-DD'
  city        TEXT
);

INSERT INTO employees (emp_id, first_name, last_name, email, gender, dept_id, manager_id, job_title, salary, bonus, hire_date, city) VALUES
  (1,  'Rajesh',  'Kumar',    'rajesh.kumar@acme.in',   'M', NULL, NULL, 'CEO',                  350000, 50000, '2015-04-01', 'Bengaluru'),
  (2,  'Priya',   'Sharma',   'priya.sharma@acme.in',   'F', 1,    1,    'VP Engineering',       220000, 30000, '2016-06-15', 'Bengaluru'),
  (3,  'Amit',    'Verma',    'amit.verma@acme.in',     'M', 3,    1,    'VP Sales',             180000, 40000, '2016-09-01', 'Mumbai'),
  (4,  'Neha',    'Gupta',    'neha.gupta@acme.in',     'F', 2,    1,    'Head of Product',      190000, 25000, '2017-01-10', 'Bengaluru'),
  (5,  'Vikram',  'Singh',    'vikram.singh@acme.in',   'M', 6,    1,    'CFO',                  200000, NULL,  '2017-03-20', 'Gurugram'),
  (6,  'Ananya',  'Iyer',     'ananya.iyer@acme.in',    'F', 1,    2,    'Engineering Manager',  160000, 15000, '2018-02-12', 'Bengaluru'),
  (7,  'Rohan',   'Mehta',    'rohan.mehta@gmail.com',  'M', 1,    6,    'Senior Engineer',      140000, 10000, '2019-07-01', 'Bengaluru'),
  (8,  'Sneha',   'Reddy',    'sneha.reddy@acme.in',    'F', 1,    6,    'Senior Engineer',      140000, NULL,  '2019-11-18', 'Hyderabad'),
  (9,  'Arjun',   'Nair',     'arjun.nair@acme.in',     'M', 1,    6,    'Software Engineer',     95000, 5000,  '2021-08-02', 'Bengaluru'),
  (10, 'Kavya',   'Pillai',   NULL,                     'F', 1,    6,    'Software Engineer',     95000, NULL,  '2022-01-17', 'Pune'),
  (11, 'Aditya',  'Joshi',    'aditya.joshi@acme.in',   'M', 1,    2,    'Engineering Manager',  155000, 12000, '2018-05-21', 'Pune'),
  (12, 'Ishaan',  'Malhotra', 'ishaan.m@yahoo.com',     'M', 1,    11,   'Software Engineer',     90000, NULL,  '2022-06-06', 'Pune'),
  (13, 'Diya',    'Kapoor',   'diya.kapoor@acme.in',    'F', 1,    11,   'Associate Engineer',    60000, NULL,  '2024-07-15', 'Pune'),
  (14, 'Karan',   'Bhatia',   'karan.bhatia@acme.in',   'M', 2,    4,    'Product Manager',      130000, 10000, '2019-04-08', 'Bengaluru'),
  (15, 'Meera',   'Das',      'meera.das@gmail.com',    'F', 2,    4,    'Product Designer',     110000, 8000,  '2020-10-05', 'Bengaluru'),
  (16, 'Sahil',   'Khan',     'sahil.khan@acme.in',     'M', 3,    3,    'Sales Manager',        120000, 20000, '2018-08-13', 'Mumbai'),
  (17, 'Pooja',   'Patel',    'pooja.patel@acme.in',    'F', 3,    16,   'Account Executive',     75000, 15000, '2020-03-02', 'Mumbai'),
  (18, 'Nikhil',  'Rao',      'nikhil.rao@acme.in',     'M', 3,    16,   'Account Executive',     75000, NULL,  '2021-12-01', 'Ahmedabad'),
  (19, 'Tanvi',   'Desai',    'tanvi.desai@acme.in',    'F', 3,    16,   'Sales Associate',       50000, 5000,  '2023-05-22', 'Mumbai'),
  (20, 'Rahul',   'Saxena',   'rahul.saxena@acme.in',   'M', 4,    3,    'Marketing Manager',    115000, 10000, '2019-01-28', 'Mumbai'),
  (21, 'Aisha',   'Siddiqui', 'aisha.s@gmail.com',      'F', 4,    20,   'Content Strategist',    70000, NULL,  '2022-09-12', 'Delhi'),
  (22, 'Manish',  'Tiwari',   'manish.tiwari@acme.in',  'M', 4,    20,   'SEO Specialist',        65000, 3000,  '2023-02-06', 'Mumbai'),
  (23, 'Swati',   'Agarwal',  'swati.agarwal@acme.in',  'F', 5,    1,    'HR Manager',           105000, 8000,  '2018-11-05', 'Pune'),
  (24, 'Varun',   'Chopra',   'varun.chopra@acme.in',   'M', 5,    23,   'HR Executive',          55000, NULL,  '2023-08-21', 'Pune'),
  (25, 'Ritu',    'Bansal',   'ritu.bansal@acme.in',    'F', 6,    5,    'Finance Analyst',       85000, 6000,  '2020-06-29', 'Gurugram'),
  (26, 'Gaurav',  'Mishra',   'gaurav.mishra@acme.in',  'M', 6,    5,    'Accountant',            60000, NULL,  '2021-03-15', 'Delhi'),
  (27, 'Farhan',  'Ali',      NULL,                     'M', NULL, 2,    'Contractor',            80000, NULL,  '2024-01-08', 'Bengaluru'),
  (28, 'Anjali',  'Menon',    'anjali.menon@acme.in',   'F', 1,    6,    'Software Engineer',    100000, 5000,  '2021-08-02', 'Bengaluru');

CREATE TABLE projects (
  project_id    INTEGER PRIMARY KEY,
  project_name  TEXT NOT NULL,
  dept_id       INTEGER REFERENCES departments(dept_id),
  start_date    TEXT NOT NULL,
  end_date      TEXT,            -- NULL = still running
  budget        INTEGER          -- NULL = not approved yet
);

INSERT INTO projects (project_id, project_name, dept_id, start_date, end_date, budget) VALUES
  (1, 'Payments Revamp',    1, '2024-01-15', NULL,         5000000),
  (2, 'Mobile App v2',      1, '2023-06-01', '2024-03-31', 3500000),
  (3, 'Search Relaunch',    2, '2024-04-01', NULL,         1200000),
  (4, 'Diwali Campaign',    4, '2024-09-01', '2024-11-15',  800000),
  (5, 'CRM Migration',      3, '2023-11-01', '2024-08-30', 1500000),
  (6, 'Payroll Automation', 5, '2024-02-01', NULL,          600000),
  (7, 'Data Platform',      1, '2025-01-10', NULL,         4000000),
  (8, 'Annual Audit',       6, '2024-12-01', NULL,         NULL);

CREATE TABLE employee_projects (
  emp_id          INTEGER REFERENCES employees(emp_id),
  project_id      INTEGER REFERENCES projects(project_id),
  role            TEXT,
  hours_per_week  INTEGER,
  PRIMARY KEY (emp_id, project_id)
);

INSERT INTO employee_projects (emp_id, project_id, role, hours_per_week) VALUES
  (7, 1, 'Tech Lead', 30), (8, 1, 'Backend', 35), (9, 1, 'Backend', 40), (28, 1, 'Frontend', 40),
  (7, 2, 'Mobile Lead', 10), (10, 2, 'Android', 40), (12, 2, 'iOS', 40),
  (14, 3, 'PM', 20), (15, 3, 'Design', 25), (8, 3, 'Backend', 5),
  (20, 4, 'Owner', 30), (21, 4, 'Content', 35), (22, 4, 'SEO', 35),
  (16, 5, 'Owner', 15), (17, 5, 'Tester', 10),
  (23, 6, 'Owner', 10), (24, 6, 'Ops', 30), (11, 6, 'Advisor', 5),
  (6, 7, 'Sponsor', 5), (13, 7, 'Data Engineer', 40), (27, 7, 'Contractor', 40);

CREATE TABLE salary_history (
  emp_id          INTEGER REFERENCES employees(emp_id),
  salary          INTEGER NOT NULL,
  effective_from  TEXT NOT NULL,
  PRIMARY KEY (emp_id, effective_from)
);

INSERT INTO salary_history (emp_id, salary, effective_from) VALUES
  (6, 130000, '2018-02-12'), (6, 150000, '2021-04-01'), (6, 160000, '2023-04-01'),
  (7,  90000, '2019-07-01'), (7, 115000, '2021-04-01'), (7, 140000, '2023-04-01'),
  (8,  95000, '2019-11-18'), (8, 120000, '2022-04-01'), (8, 140000, '2024-04-01'),
  (9,  80000, '2021-08-02'), (9,  95000, '2023-04-01'),
  (17, 60000, '2020-03-02'), (17, 70000, '2022-04-01'), (17, 75000, '2024-04-01'),
  (19, 50000, '2023-05-22'),
  (25, 70000, '2020-06-29'), (25, 78000, '2022-04-01'), (25, 85000, '2024-04-01'),
  (28, 85000, '2021-08-02'), (28, 92000, '2023-04-01'), (28, 100000, '2024-04-01');
