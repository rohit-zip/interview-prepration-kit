-- school: teachers, courses, students, enrollments.
-- Deliberate edge cases: a course with no teacher (108) and no enrollments, a teacher who teaches
-- nothing (6), a student with no enrollments (13), NULL scores (course still running), score ties.

CREATE TABLE teachers (
  teacher_id  INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  department  TEXT NOT NULL,
  hire_date   TEXT NOT NULL,
  salary      INTEGER NOT NULL
);

INSERT INTO teachers (teacher_id, name, department, hire_date, salary) VALUES
  (1, 'Dr. Sunita Rao',   'Computer Science', '2010-07-01', 185000),
  (2, 'Prof. Anil Mehra', 'Computer Science', '2014-01-15', 160000),
  (3, 'Dr. Kavita Nair',  'Mathematics',      '2012-08-20', 150000),
  (4, 'Prof. Ramesh Iyer','Physics',          '2009-06-10', 170000),
  (5, 'Dr. Farah Khan',   'Humanities',       '2018-03-05', 120000),
  (6, 'Mr. Deepak Joshi', 'Mathematics',      '2021-07-12',  90000);

CREATE TABLE courses (
  course_id   INTEGER PRIMARY KEY,
  title       TEXT NOT NULL,
  department  TEXT NOT NULL,
  credits     INTEGER NOT NULL,
  teacher_id  INTEGER REFERENCES teachers(teacher_id)
);

INSERT INTO courses (course_id, title, department, credits, teacher_id) VALUES
  (101, 'Data Structures',      'Computer Science', 4, 1),
  (102, 'Databases',            'Computer Science', 4, 2),
  (103, 'Operating Systems',    'Computer Science', 4, 1),
  (104, 'Discrete Mathematics', 'Mathematics',      3, 3),
  (105, 'Linear Algebra',       'Mathematics',      3, 3),
  (106, 'Physics I',            'Physics',          4, 4),
  (107, 'Technical Writing',    'Humanities',       2, 5),
  (108, 'Machine Learning',     'Computer Science', 4, NULL);

CREATE TABLE students (
  student_id       INTEGER PRIMARY KEY,
  name             TEXT NOT NULL,
  gender           TEXT,
  birth_date       TEXT,
  city             TEXT,
  enrollment_year  INTEGER NOT NULL
);

INSERT INTO students (student_id, name, gender, birth_date, city, enrollment_year) VALUES
  (1,  'Aditi Sharma',   'F', '2004-03-14', 'Delhi',      2022),
  (2,  'Bhuvan Rao',     'M', '2003-11-02', 'Hyderabad',  2022),
  (3,  'Charu Gupta',    'F', '2004-07-21', 'Jaipur',     2022),
  (4,  'Dev Malhotra',   'M', '2004-01-30', 'Delhi',      2022),
  (5,  'Elina Thomas',   'F', '2005-05-09', 'Kochi',      2023),
  (6,  'Faizan Ahmed',   'M', '2005-02-17', 'Lucknow',    2023),
  (7,  'Gauri Kulkarni', 'F', '2005-09-25', 'Pune',       2023),
  (8,  'Hemant Yadav',   'M', '2004-12-12', 'Patna',      2023),
  (9,  'Ira Banerjee',   'F', '2006-04-03', 'Kolkata',    2024),
  (10, 'Jatin Arora',    'M', '2006-08-19', 'Chandigarh', 2024),
  (11, 'Kriti Saxena',   'F', '2006-01-11', 'Delhi',      2024),
  (12, 'Lakshay Bhatt',  'M', '2005-10-07', 'Ahmedabad',  2024),
  (13, 'Mitali Sen',     'F', '2006-06-28', 'Kolkata',    2024),
  (14, 'Naveen Kumar',   'M', '2003-12-30', 'Chennai',    2022),
  (15, 'Ojas Pandey',    'M', '2005-03-22', 'Varanasi',   2023);

CREATE TABLE enrollments (
  student_id  INTEGER NOT NULL REFERENCES students(student_id),
  course_id   INTEGER NOT NULL REFERENCES courses(course_id),
  semester    TEXT NOT NULL,     -- e.g. '2024-Fall'
  score       INTEGER,           -- NULL = not graded yet
  PRIMARY KEY (student_id, course_id)
);

INSERT INTO enrollments (student_id, course_id, semester, score) VALUES
  (1, 101, '2023-Fall', 88),  (1, 102, '2024-Spring', 92), (1, 104, '2023-Fall', 75),  (1, 103, '2024-Fall', 81),
  (2, 101, '2023-Fall', 67),  (2, 104, '2023-Fall', 58),   (2, 106, '2024-Spring', 72),(2, 102, '2024-Spring', 67),
  (3, 101, '2023-Fall', 95),  (3, 102, '2024-Spring', 89), (3, 105, '2024-Spring', 91),(3, 107, '2024-Fall', 84),
  (4, 101, '2023-Fall', 45),  (4, 106, '2024-Spring', 51), (4, 104, '2023-Fall', 62),
  (14, 101, '2023-Fall', 88), (14, 103, '2024-Fall', 90),  (14, 105, '2024-Spring', 77),
  (5, 101, '2024-Fall', 79),  (5, 104, '2024-Fall', 85),   (5, 107, '2024-Fall', 92),
  (6, 101, '2024-Fall', 92),  (6, 102, '2025-Spring', NULL),(6, 106, '2024-Fall', 66),
  (7, 101, '2024-Fall', 92),  (7, 105, '2025-Spring', NULL),(7, 104, '2024-Fall', 70),
  (8, 106, '2024-Fall', 38),  (8, 104, '2024-Fall', 55),
  (15, 101, '2024-Fall', 73), (15, 102, '2025-Spring', NULL),
  (9, 101, '2025-Spring', NULL), (9, 104, '2025-Spring', NULL),
  (10, 107, '2025-Spring', NULL),(10, 106, '2025-Spring', NULL),
  (11, 101, '2025-Spring', NULL),
  (12, 104, '2025-Spring', NULL),(12, 105, '2025-Spring', NULL);
