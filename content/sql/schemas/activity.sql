-- activity: users, logins (timestamps, several per day possible), transactions, daily_sales, events.
-- Built for window functions, running totals, consecutive-day streaks, gaps & islands and funnels.
-- Deliberate edge cases: a user who never logs in (7), two logins on the same day, a store with
-- missing days in daily_sales, users who drop out of the funnel.

CREATE TABLE users (
  user_id      INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  country      TEXT,
  signup_date  TEXT NOT NULL
);

INSERT INTO users (user_id, name, country, signup_date) VALUES
  (1, 'Aman',   'India',     '2024-12-20'),
  (2, 'Bella',  'USA',       '2024-12-22'),
  (3, 'Chen',   'Singapore', '2024-12-28'),
  (4, 'Divya',  'India',     '2025-01-02'),
  (5, 'Emeka',  'Nigeria',   '2025-01-05'),
  (6, 'Fatima', 'UAE',       '2025-01-06'),
  (7, 'Gopal',  'India',     '2025-01-10'),
  (8, 'Hana',   'Japan',     '2025-01-12');

CREATE TABLE logins (
  login_id    INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(user_id),
  login_time  TEXT NOT NULL      -- 'YYYY-MM-DD HH:MM:SS'
);

INSERT INTO logins (login_id, user_id, login_time) VALUES
  (1,  1, '2025-01-01 09:10:00'), (2,  1, '2025-01-02 08:55:00'), (3,  1, '2025-01-03 09:20:00'),
  (4,  1, '2025-01-03 21:05:00'), (5,  1, '2025-01-04 10:00:00'), (6,  1, '2025-01-06 09:30:00'),
  (7,  1, '2025-01-07 09:15:00'), (8,  1, '2025-01-10 08:40:00'), (9,  1, '2025-01-11 09:00:00'),
  (10, 1, '2025-01-12 11:25:00'), (11, 1, '2025-01-13 09:05:00'), (12, 1, '2025-01-14 07:50:00'),
  (13, 2, '2025-01-02 18:00:00'), (14, 2, '2025-01-03 19:10:00'), (15, 2, '2025-01-05 20:00:00'),
  (16, 2, '2025-01-06 18:45:00'), (17, 2, '2025-01-07 19:30:00'), (18, 2, '2025-01-09 21:00:00'),
  (19, 3, '2025-01-01 12:00:00'), (20, 3, '2025-01-02 12:10:00'), (21, 3, '2025-01-03 12:05:00'),
  (22, 3, '2025-01-04 13:00:00'), (23, 3, '2025-01-05 12:30:00'), (24, 3, '2025-01-06 12:20:00'),
  (25, 3, '2025-01-07 12:15:00'), (26, 3, '2025-01-07 22:40:00'),
  (27, 4, '2025-01-03 10:00:00'), (28, 4, '2025-01-10 10:30:00'), (29, 4, '2025-01-11 11:00:00'),
  (30, 5, '2025-01-05 07:00:00'), (31, 5, '2025-01-06 07:10:00'), (32, 5, '2025-01-07 07:05:00'),
  (33, 5, '2025-01-08 07:20:00'),
  (34, 6, '2025-01-06 16:00:00'),
  (35, 8, '2025-01-12 23:10:00'), (36, 8, '2025-01-13 22:50:00'), (37, 8, '2025-01-14 23:30:00');

CREATE TABLE transactions (
  txn_id    INTEGER PRIMARY KEY,
  user_id   INTEGER NOT NULL REFERENCES users(user_id),
  amount    INTEGER NOT NULL,
  txn_type  TEXT NOT NULL,       -- credit | debit
  txn_date  TEXT NOT NULL
);

INSERT INTO transactions (txn_id, user_id, amount, txn_type, txn_date) VALUES
  (1,  1, 5000, 'credit', '2025-01-01'), (2,  1, 1200, 'debit',  '2025-01-03'), (3,  1,  800, 'debit',  '2025-01-07'),
  (4,  1, 3000, 'credit', '2025-01-15'), (5,  1, 2500, 'debit',  '2025-02-02'), (6,  1,  400, 'debit',  '2025-02-20'),
  (7,  2, 2000, 'credit', '2025-01-02'), (8,  2,  500, 'debit',  '2025-01-05'), (9,  2,  500, 'debit',  '2025-01-06'),
  (10, 2, 1500, 'credit', '2025-02-01'), (11, 2, 2200, 'debit',  '2025-02-14'),
  (12, 3, 8000, 'credit', '2025-01-01'), (13, 3, 3000, 'debit',  '2025-01-10'), (14, 3, 3000, 'debit',  '2025-01-20'),
  (15, 3, 1000, 'debit',  '2025-03-01'),
  (16, 4, 1000, 'credit', '2025-01-03'), (17, 4,  250, 'debit',  '2025-01-11'),
  (18, 5, 6000, 'credit', '2025-01-05'), (19, 5, 1750, 'debit',  '2025-01-08'), (20, 5, 1750, 'debit',  '2025-02-08'),
  (21, 6,  700, 'credit', '2025-01-06'),
  (22, 8, 4000, 'credit', '2025-01-12'), (23, 8, 3900, 'debit',  '2025-01-14'), (24, 8, 1000, 'credit', '2025-03-01');

CREATE TABLE daily_sales (
  sale_date  TEXT NOT NULL,
  store      TEXT NOT NULL,
  amount     INTEGER NOT NULL,
  PRIMARY KEY (sale_date, store)
);

INSERT INTO daily_sales (sale_date, store, amount) VALUES
  ('2025-01-01', 'Koramangala', 42000), ('2025-01-02', 'Koramangala', 38500), ('2025-01-03', 'Koramangala', 40100),
  ('2025-01-04', 'Koramangala', 55200), ('2025-01-05', 'Koramangala', 61000), ('2025-01-06', 'Koramangala', 35000),
  ('2025-01-07', 'Koramangala', 36800), ('2025-01-08', 'Koramangala', 39900), ('2025-01-09', 'Koramangala', 41500),
  ('2025-01-10', 'Koramangala', 44000), ('2025-01-11', 'Koramangala', 58800), ('2025-01-12', 'Koramangala', 63500),
  ('2025-01-13', 'Koramangala', 37200), ('2025-01-14', 'Koramangala', 38000),
  ('2025-01-01', 'Indiranagar', 51000), ('2025-01-02', 'Indiranagar', 47000), ('2025-01-03', 'Indiranagar', 47000),
  ('2025-01-05', 'Indiranagar', 72000), ('2025-01-06', 'Indiranagar', 43000), ('2025-01-07', 'Indiranagar', 45500),
  ('2025-01-08', 'Indiranagar', 46000), ('2025-01-11', 'Indiranagar', 69000), ('2025-01-12', 'Indiranagar', 74500),
  ('2025-01-13', 'Indiranagar', 44200), ('2025-01-14', 'Indiranagar', 45800);

CREATE TABLE events (
  event_id    INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(user_id),
  event_type  TEXT NOT NULL,     -- view | add_to_cart | checkout | purchase
  event_time  TEXT NOT NULL
);

INSERT INTO events (event_id, user_id, event_type, event_time) VALUES
  (1,  1, 'view',        '2025-01-03 09:21:00'), (2,  1, 'add_to_cart', '2025-01-03 09:25:00'),
  (3,  1, 'checkout',    '2025-01-03 09:27:00'), (4,  1, 'purchase',    '2025-01-03 09:28:00'),
  (5,  2, 'view',        '2025-01-05 20:01:00'), (6,  2, 'add_to_cart', '2025-01-05 20:06:00'),
  (7,  3, 'view',        '2025-01-02 12:11:00'), (8,  3, 'view',        '2025-01-04 13:02:00'),
  (9,  3, 'add_to_cart', '2025-01-04 13:05:00'), (10, 3, 'checkout',    '2025-01-04 13:09:00'),
  (11, 4, 'view',        '2025-01-10 10:31:00'),
  (12, 5, 'view',        '2025-01-06 07:11:00'), (13, 5, 'add_to_cart', '2025-01-06 07:13:00'),
  (14, 5, 'checkout',    '2025-01-06 07:15:00'), (15, 5, 'purchase',    '2025-01-06 07:16:00'),
  (16, 6, 'view',        '2025-01-06 16:02:00'),
  (17, 8, 'view',        '2025-01-13 22:51:00'), (18, 8, 'add_to_cart', '2025-01-13 22:55:00'),
  (19, 8, 'checkout',    '2025-01-14 23:31:00'), (20, 8, 'purchase',    '2025-01-14 23:33:00');
