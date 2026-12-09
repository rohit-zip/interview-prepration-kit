-- shop: an Indian e-commerce store. categories (with parent hierarchy), products, customers,
-- orders, order_items, reviews.
-- Deliberate edge cases: customers with no orders (8, 10), products never ordered (18, 19, 20),
-- a product with NULL category (20), NULL customer email, cancelled/returned/pending orders,
-- unit_price that differs from the current list price (discounts).

CREATE TABLE categories (
  category_id    INTEGER PRIMARY KEY,
  category_name  TEXT NOT NULL,
  parent_id      INTEGER REFERENCES categories(category_id)
);

INSERT INTO categories (category_id, category_name, parent_id) VALUES
  (1, 'Electronics', NULL), (2, 'Mobiles', 1), (3, 'Laptops', 1), (4, 'Accessories', 1),
  (5, 'Fashion', NULL), (6, 'Men', 5), (7, 'Women', 5),
  (8, 'Home & Kitchen', NULL),
  (9, 'Books', NULL), (10, 'Fiction', 9);

CREATE TABLE products (
  product_id    INTEGER PRIMARY KEY,
  product_name  TEXT NOT NULL,
  category_id   INTEGER REFERENCES categories(category_id),
  brand         TEXT,
  price         INTEGER NOT NULL,   -- current list price in INR
  stock         INTEGER NOT NULL,
  launched_on   TEXT
);

INSERT INTO products (product_id, product_name, category_id, brand, price, stock, launched_on) VALUES
  (1,  'Galaxy S24',               2,  'Samsung',       74999,  12, '2024-01-17'),
  (2,  'iPhone 15',                2,  'Apple',         79900,   8, '2023-09-12'),
  (3,  'Redmi Note 13',            2,  'Xiaomi',        17999,  40, '2024-01-04'),
  (4,  'MacBook Air M3',           3,  'Apple',        114900,   5, '2024-03-04'),
  (5,  'ThinkPad E14',             3,  'Lenovo',        68990,   0, '2023-05-20'),
  (6,  'Airdopes 141',             4,  'boAt',           1299, 150, '2022-03-10'),
  (7,  'Power Bank 20000mAh',      4,  'Anker',          2499,  60, '2023-02-01'),
  (8,  'USB-C Cable 1m',           4,  'Anker',           499, 300, '2021-07-15'),
  (9,  '511 Slim Jeans',           6,  'Levis',          2999,  35, '2022-08-01'),
  (10, 'Cotton Kurta',             6,  'Fabindia',       1499,  20, '2023-10-01'),
  (11, 'Kanjivaram Silk Saree',    7,  'Nalli',          8999,   6, '2023-10-15'),
  (12, 'Running Shoes',            6,  'Nike',           6499,   0, '2024-02-20'),
  (13, 'Pressure Cooker 5L',       8,  'Prestige',       2199,  25, '2021-01-10'),
  (14, 'Steel Water Bottle',       8,  'Milton',          549,  80, '2022-04-01'),
  (15, 'Non-stick Tawa',           8,  'Prestige',        899,  18, '2022-06-18'),
  (16, 'Atomic Habits',            9,  'Penguin',         499,  70, '2018-10-16'),
  (17, 'The White Tiger',          10, 'HarperCollins',   399,  15, '2008-04-22'),
  (18, 'Wireless Mouse',           4,  'Logitech',        799,   0, '2023-11-11'),
  (19, 'Smart Watch',              4,  'Noise',          3499,  22, '2024-06-01'),
  (20, 'Yoga Mat',                 NULL, 'Boldfit',       699,  40, '2024-07-01');

CREATE TABLE customers (
  customer_id  INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  email        TEXT,
  city         TEXT,
  signup_date  TEXT NOT NULL,
  referred_by  INTEGER REFERENCES customers(customer_id)
);

INSERT INTO customers (customer_id, name, email, city, signup_date, referred_by) VALUES
  (1,  'Aarav Shah',     'aarav@example.com',   'Mumbai',     '2023-01-12', NULL),
  (2,  'Bhavna Joshi',   'bhavna@example.com',  'Pune',       '2023-02-03', 1),
  (3,  'Chirag Patel',   'chirag@example.com',  'Ahmedabad',  '2023-03-15', NULL),
  (4,  'Deepika Rao',    NULL,                  'Bengaluru',  '2023-04-20', 2),
  (5,  'Esha Kulkarni',  'esha@example.com',    'Pune',       '2023-06-01', NULL),
  (6,  'Farooq Sheikh',  'farooq@example.com',  'Hyderabad',  '2023-07-09', 1),
  (7,  'Gita Menon',     'gita@example.com',    'Kochi',      '2023-09-23', NULL),
  (8,  'Harsh Vardhan',  'harsh@example.com',   'Delhi',      '2024-01-05', NULL),
  (9,  'Isha Malik',     'isha@example.com',    'Delhi',      '2024-02-14', 6),
  (10, 'Jay Mehta',      'jay@example.com',     'Mumbai',     '2024-05-30', NULL),
  (11, 'Kiran Bedi',     'kiran@example.com',   'Chandigarh', '2024-08-19', NULL),
  (12, 'Lata Iyer',      'lata@example.com',    'Chennai',    '2024-11-02', 7);

CREATE TABLE orders (
  order_id        INTEGER PRIMARY KEY,
  customer_id     INTEGER NOT NULL REFERENCES customers(customer_id),
  order_date      TEXT NOT NULL,
  status          TEXT NOT NULL,   -- delivered | shipped | pending | cancelled | returned
  payment_method  TEXT             -- UPI | Card | COD | NetBanking
);

INSERT INTO orders (order_id, customer_id, order_date, status, payment_method) VALUES
  (1,  1,  '2024-01-15', 'delivered', 'UPI'),
  (2,  2,  '2024-01-20', 'delivered', 'Card'),
  (3,  1,  '2024-02-02', 'delivered', 'UPI'),
  (4,  3,  '2024-02-14', 'cancelled', 'COD'),
  (5,  4,  '2024-03-05', 'delivered', 'UPI'),
  (6,  5,  '2024-03-18', 'returned',  'Card'),
  (7,  2,  '2024-04-01', 'delivered', 'UPI'),
  (8,  6,  '2024-04-22', 'delivered', 'NetBanking'),
  (9,  7,  '2024-05-10', 'delivered', 'UPI'),
  (10, 1,  '2024-05-28', 'delivered', 'Card'),
  (11, 9,  '2024-06-12', 'delivered', 'UPI'),
  (12, 3,  '2024-06-30', 'delivered', 'COD'),
  (13, 4,  '2024-07-19', 'cancelled', 'UPI'),
  (14, 5,  '2024-08-08', 'delivered', 'UPI'),
  (15, 6,  '2024-08-25', 'delivered', 'Card'),
  (16, 11, '2024-09-14', 'delivered', 'UPI'),
  (17, 2,  '2024-10-01', 'delivered', 'UPI'),
  (18, 1,  '2024-10-28', 'delivered', 'UPI'),
  (19, 9,  '2024-10-30', 'returned',  'Card'),
  (20, 7,  '2024-11-11', 'delivered', 'UPI'),
  (21, 12, '2024-11-20', 'delivered', 'COD'),
  (22, 3,  '2024-12-05', 'delivered', 'UPI'),
  (23, 5,  '2025-01-09', 'delivered', 'Card'),
  (24, 4,  '2025-01-26', 'shipped',   'UPI'),
  (25, 1,  '2025-02-10', 'shipped',   'UPI'),
  (26, 6,  '2025-02-18', 'pending',   'COD'),
  (27, 11, '2025-02-25', 'pending',   'UPI'),
  (28, 2,  '2025-03-01', 'cancelled', 'Card'),
  (29, 12, '2025-03-03', 'pending',   'UPI'),
  (30, 9,  '2025-03-05', 'shipped',   'UPI');

CREATE TABLE order_items (
  order_id    INTEGER NOT NULL REFERENCES orders(order_id),
  product_id  INTEGER NOT NULL REFERENCES products(product_id),
  quantity    INTEGER NOT NULL,
  unit_price  INTEGER NOT NULL,   -- price actually paid per unit (after discount)
  PRIMARY KEY (order_id, product_id)
);

INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
  (1, 6, 2, 1199),   (1, 8, 3, 499),
  (2, 3, 1, 17499),
  (3, 16, 1, 449),   (3, 17, 2, 399),
  (4, 1, 1, 72999),
  (5, 9, 2, 2799),   (5, 10, 1, 1499),
  (6, 12, 1, 6499),
  (7, 13, 1, 1999),  (7, 15, 2, 899),
  (8, 2, 1, 77900),  (8, 8, 2, 499),
  (9, 11, 1, 8499),
  (10, 7, 1, 2299),  (10, 6, 1, 1299),
  (11, 4, 1, 109900),
  (12, 14, 4, 549),  (12, 15, 1, 849),
  (13, 5, 1, 66990),
  (14, 16, 3, 449),
  (15, 9, 1, 2999),  (15, 12, 1, 5999),
  (16, 3, 2, 16999), (16, 8, 2, 499),
  (17, 1, 1, 69999), (17, 6, 1, 1199),
  (18, 2, 1, 74900), (18, 7, 1, 2199), (18, 11, 1, 7999),
  (19, 4, 1, 104900),
  (20, 10, 2, 1399), (20, 13, 1, 2199),
  (21, 17, 1, 399),  (21, 14, 2, 549),
  (22, 6, 3, 1099),
  (23, 3, 1, 17999), (23, 7, 1, 2499),
  (24, 9, 1, 2999),
  (25, 16, 2, 499),  (25, 15, 1, 899),
  (26, 13, 1, 2199),
  (27, 1, 1, 74999),
  (28, 2, 1, 79900),
  (29, 11, 1, 8999),
  (30, 6, 2, 1299),  (30, 8, 1, 499);

CREATE TABLE reviews (
  review_id    INTEGER PRIMARY KEY,
  product_id   INTEGER NOT NULL REFERENCES products(product_id),
  customer_id  INTEGER NOT NULL REFERENCES customers(customer_id),
  rating       INTEGER NOT NULL,   -- 1..5
  review_date  TEXT NOT NULL
);

INSERT INTO reviews (review_id, product_id, customer_id, rating, review_date) VALUES
  (1, 6, 1, 4, '2024-01-25'),  (2, 3, 2, 5, '2024-01-30'),  (3, 16, 1, 5, '2024-02-10'),
  (4, 9, 4, 3, '2024-03-15'),  (5, 13, 2, 4, '2024-04-08'), (6, 2, 6, 5, '2024-05-01'),
  (7, 11, 7, 5, '2024-05-20'), (8, 7, 1, 4, '2024-06-05'),  (9, 4, 9, 5, '2024-06-25'),
  (10, 14, 3, 2, '2024-07-08'),(11, 16, 5, 4, '2024-08-20'),(12, 9, 6, 4, '2024-09-02'),
  (13, 3, 11, 3, '2024-09-25'),(14, 1, 2, 4, '2024-10-12'), (15, 6, 3, 2, '2024-12-15'),
  (16, 17, 12, 5, '2024-12-01');
