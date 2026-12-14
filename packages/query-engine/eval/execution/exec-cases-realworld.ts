import type { ExecCase } from "./exec-cases.js";

export const EXEC_CASES_REALWORLD: ExecCase[] = [

  {
    id: "rw-easy-01",
    question: "List all employees with their names and salaries.",
    schema: "hr",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, salary FROM employees"
  },
  {
    id: "rw-easy-02",
    question: "Show employees earning more than ₹80,000.",
    schema: "hr",
    difficulty: "easy",
    category: "numeric-filter+currency",
    goldSql: "SELECT * FROM employees WHERE salary > 80000"
  },
  {
    id: "rw-easy-03",
    question: "Find employees younger than 30.",
    schema: "hr",
    difficulty: "easy",
    category: "numeric-filter",
    goldSql: "SELECT * FROM employees WHERE age < 30"
  },
  {
    id: "rw-easy-04",
    question: "List employees from Pune.",
    schema: "hr",
    difficulty: "easy",
    category: "equality-filter",
    goldSql: "SELECT * FROM employees WHERE city = 'Pune'"
  },
  {
    id: "rw-easy-05",
    question: "Show the 5 highest paid employees.",
    schema: "hr",
    difficulty: "easy",
    category: "top-n",
    ordered: true,
    goldSql: "SELECT name, salary FROM employees ORDER BY salary DESC, id LIMIT 5"
  },
  {
    id: "rw-easy-06",
    question: "How many employees are there in total?",
    schema: "hr",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM employees"
  },
  {
    id: "rw-easy-07",
    question: "What is the average employee age?",
    schema: "hr",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT AVG(age) AS avg_age FROM employees"
  },
  {
    id: "rw-easy-08",
    question: "List employees hired in 2023.",
    schema: "hr",
    difficulty: "easy",
    category: "date-filter",
    goldSql:
      "SELECT name, hire_date FROM employees WHERE hire_date >= '2023-01-01' AND hire_date < '2024-01-01'"
  },
  {
    id: "rw-easy-09",
    question: "Show employees whose names start with A.",
    schema: "hr",
    difficulty: "easy",
    category: "string-match",
    goldSql: "SELECT name FROM employees WHERE name LIKE 'A%'"
  },
  {
    id: "rw-easy-10",
    question: "Find the total salary budget across all employees.",
    schema: "hr",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT SUM(salary) AS total_salary FROM employees"
  },
  // ---- ecommerce ----
  {
    id: "rw-easy-11",
    question: "Show all products with their prices.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, price FROM products"
  },
  {
    id: "rw-easy-12",
    question: "Find products priced above 100.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "numeric-filter",
    goldSql: "SELECT name, price FROM products WHERE price > 100"
  },
  {
    id: "rw-easy-13",
    question: "List customers from India.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "equality-filter",
    goldSql: "SELECT name, city, country FROM customers WHERE country = 'India'"
  },
  {
    id: "rw-easy-14",
    question: "Show orders with status delivered.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "equality-filter",
    goldSql: "SELECT id, order_date, total FROM orders WHERE status = 'delivered'"
  },
  {
    id: "rw-easy-15",
    question: "What is the total value of all orders?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT SUM(total) AS total_value FROM orders"
  },
  {
    id: "rw-easy-16",
    question: "Show the 5 cheapest products.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "bottom-n",
    ordered: true,
    goldSql: "SELECT name, price FROM products ORDER BY price ASC, id LIMIT 5"
  },
  {
    id: "rw-easy-17",
    question: "How many orders were placed?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM orders"
  },
  {
    id: "rw-easy-18",
    question: "Find products with stock below 50.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "numeric-filter",
    goldSql: "SELECT name, stock FROM products WHERE stock < 50"
  },
  // ---- university ----
  {
    id: "rw-easy-19",
    question: "List all students with their GPAs.",
    schema: "university",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, gpa FROM students"
  },
  {
    id: "rw-easy-20",
    question: "Show students with a GPA above 3.5.",
    schema: "university",
    difficulty: "easy",
    category: "numeric-filter",
    goldSql: "SELECT name, gpa FROM students WHERE gpa > 3.5"
  },
  {
    id: "rw-easy-21",
    question: "How many courses are there?",
    schema: "university",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM courses"
  },
  {
    id: "rw-easy-22",
    question: "List courses in the Computer Science department.",
    schema: "university",
    difficulty: "easy",
    category: "equality-filter",
    goldSql: "SELECT name, credits FROM courses WHERE department = 'Computer Science'"
  },
  {
    id: "rw-easy-23",
    question: "How many enrollments were recorded in Fall 2024?",
    schema: "university",
    difficulty: "easy",
    category: "equality-filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM enrollments WHERE semester = 'Fall 2024'"
  },
  {
    id: "rw-easy-24",
    question: "Find the highest GPA among all students.",
    schema: "university",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT MAX(gpa) AS max_gpa FROM students"
  },
  // ---- finance ----
  {
    id: "rw-easy-25",
    question: "List all accounts with their balances.",
    schema: "finance",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, type, balance FROM accounts"
  },
  {
    id: "rw-easy-26",
    question: "Show accounts with a negative balance.",
    schema: "finance",
    difficulty: "easy",
    category: "numeric-filter",
    goldSql: "SELECT name, balance FROM accounts WHERE balance < 0"
  },
  {
    id: "rw-easy-27",
    question: "What is the total balance across all checking accounts?",
    schema: "finance",
    difficulty: "easy",
    category: "aggregate+filter",
    goldSql: "SELECT SUM(balance) AS total_balance FROM accounts WHERE type = 'checking'"
  },
  {
    id: "rw-easy-28",
    question: "How many transactions were recorded?",
    schema: "finance",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM transactions"
  },
  {
    id: "rw-easy-29",
    question: "Show all savings accounts.",
    schema: "finance",
    difficulty: "easy",
    category: "equality-filter",
    goldSql: "SELECT name, balance FROM accounts WHERE type = 'savings'"
  },
  {
    id: "rw-easy-30",
    question: "Find the largest account balance.",
    schema: "finance",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT MAX(balance) AS max_balance FROM accounts"
  },

  /* ============================ MEDIUM (30) ============================ */
  // ---- hr ----
  {
    id: "rw-med-01",
    question: "How many employees are in each department?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT d.name AS department, COUNT(e.id) AS employee_count FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name ORDER BY d.name"
  },
  {
    id: "rw-med-02",
    question: "Show employees earning more than ₹75,000 who live in Pune.",
    schema: "hr",
    difficulty: "medium",
    category: "multi-filter+currency",
    goldSql: "SELECT name, salary, city FROM employees WHERE salary > 75000 AND city = 'Pune'"
  },
  {
    id: "rw-med-03",
    question: "Which department has the highest average salary?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by+aggregate+top",
    goldSql:
      "SELECT d.name AS department, AVG(e.salary) AS avg_salary FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name ORDER BY avg_salary DESC LIMIT 1"
  },
  {
    id: "rw-med-04",
    question: "List employees hired since 2022.",
    schema: "hr",
    difficulty: "medium",
    category: "date-filter",
    goldSql:
      "SELECT name, hire_date FROM employees WHERE hire_date >= '2022-01-01' ORDER BY hire_date"
  },
  {
    id: "rw-med-05",
    question: "Show the top 3 departments by total project budget.",
    schema: "hr",
    difficulty: "medium",
    category: "group-by+join+top-n",
    ordered: true,
    goldSql:
      "SELECT d.name AS department, SUM(p.budget) AS total_budget FROM projects p JOIN departments d ON p.department_id = d.id GROUP BY d.name ORDER BY total_budget DESC, d.name LIMIT 3"
  },
  {
    id: "rw-med-06",
    question: "Find employees who are project leads.",
    schema: "hr",
    difficulty: "medium",
    category: "join+filter",
    goldSql:
      "SELECT DISTINCT e.name FROM employees e JOIN employee_projects ep ON e.id = ep.employee_id WHERE ep.role = 'Lead' ORDER BY e.name"
  },
  {
    id: "rw-med-07",
    question: "What is the average salary for each city?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql: "SELECT city, AVG(salary) AS avg_salary FROM employees GROUP BY city ORDER BY city"
  },
  {
    id: "rw-med-08",
    question: "Show employees older than 35 earning more than ₹90,000.",
    schema: "hr",
    difficulty: "medium",
    category: "multi-comparison",
    goldSql: "SELECT name, age, salary FROM employees WHERE age > 35 AND salary > 90000"
  },
  // ---- ecommerce ----
  {
    id: "rw-med-09",
    question: "Show customers with their total order value.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS total_spent FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name ORDER BY c.name"
  },
  {
    id: "rw-med-10",
    question: "Find orders with a total above 150.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "numeric-filter",
    goldSql: "SELECT id, order_date, total FROM orders WHERE total > 150 ORDER BY total DESC"
  },
  {
    id: "rw-med-11",
    question: "Calculate total sales for each order status.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql:
      "SELECT status, SUM(total) AS total_sales, COUNT(*) AS order_count FROM orders GROUP BY status ORDER BY status"
  },
  {
    id: "rw-med-12",
    question: "Show customers from India and their total order value.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "join+group-by+filter",
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS total_spent FROM customers c JOIN orders o ON c.id = o.customer_id WHERE c.country = 'India' GROUP BY c.name ORDER BY c.name"
  },
  {
    id: "rw-med-13",
    question: "What is the average product price in each category?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql:
      "SELECT category, AVG(price) AS avg_price FROM products GROUP BY category ORDER BY category"
  },
  {
    id: "rw-med-14",
    question: "Show orders placed in January 2024.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "date-filter",
    goldSql:
      "SELECT id, order_date, total FROM orders WHERE order_date >= '2024-01-01' AND order_date < '2024-02-01' ORDER BY order_date"
  },
  {
    id: "rw-med-15",
    question: "How much total order value came from delivered orders?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "aggregate+filter",
    goldSql: "SELECT SUM(total) AS total_delivered_value FROM orders WHERE status = 'delivered'"
  },
  {
    id: "rw-med-16",
    question: "List payment methods with the total amount paid for each.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql:
      "SELECT method, SUM(amount) AS total_paid, COUNT(*) AS payment_count FROM payments GROUP BY method ORDER BY method"
  },
  // ---- university ----
  {
    id: "rw-med-17",
    question: "How many students are enrolled in each course?",
    schema: "university",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT c.name AS course, COUNT(e.id) AS enrollment_count FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name ORDER BY c.name"
  },
  {
    id: "rw-med-18",
    question: "Show students with a GPA above 3.5 enrolled in Computer Science courses.",
    schema: "university",
    difficulty: "medium",
    category: "join+multi-filter",
    goldSql:
      "SELECT DISTINCT s.name, s.gpa FROM students s JOIN enrollments e ON s.id = e.student_id JOIN courses c ON e.course_id = c.id WHERE s.gpa > 3.5 AND c.department = 'Computer Science' ORDER BY s.name"
  },
  {
    id: "rw-med-19",
    question: "Which course has the most enrollments?",
    schema: "university",
    difficulty: "medium",
    category: "group-by+top",
    goldSql:
      "SELECT c.name AS course, COUNT(e.id) AS enrollment_count FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name ORDER BY enrollment_count DESC, c.name LIMIT 1"
  },
  {
    id: "rw-med-20",
    question: "Calculate the average GPA for each course.",
    schema: "university",
    difficulty: "medium",
    category: "join+group-by+aggregate",
    goldSql:
      "SELECT c.name AS course, AVG(s.gpa) AS avg_gpa FROM enrollments e JOIN courses c ON e.course_id = c.id JOIN students s ON e.student_id = s.id GROUP BY c.name ORDER BY c.name"
  },
  {
    id: "rw-med-21",
    question: "Show students who received an A grade.",
    schema: "university",
    difficulty: "medium",
    category: "join+filter",
    goldSql:
      "SELECT DISTINCT s.name FROM students s JOIN enrollments e ON s.id = e.student_id WHERE e.grade = 'A' ORDER BY s.name"
  },
  {
    id: "rw-med-22",
    question: "Find courses with more than 8 enrollments.",
    schema: "university",
    difficulty: "medium",
    category: "group-by+having",
    goldSql:
      "SELECT c.name AS course, COUNT(e.id) AS enrollment_count FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name HAVING COUNT(e.id) > 8 ORDER BY c.name"
  },
  {
    id: "rw-med-23",
    question: "What is the total scholarship amount awarded?",
    schema: "university",
    difficulty: "medium",
    category: "aggregate+empty",
    goldSql: "SELECT SUM(amount) AS total_amount FROM scholarships"
  },
  // ---- finance ----
  {
    id: "rw-med-24",
    question: "Show the total transaction amount for each account.",
    schema: "finance",
    difficulty: "medium",
    category: "join+group-by",
    goldSql:
      "SELECT a.name AS account, SUM(t.amount) AS total_amount, COUNT(*) AS txn_count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name ORDER BY a.name"
  },
  {
    id: "rw-med-25",
    question: "Find accounts with a balance above ₹50,000.",
    schema: "finance",
    difficulty: "medium",
    category: "numeric-filter+currency",
    goldSql: "SELECT name, type, balance FROM accounts WHERE balance > 50000 ORDER BY balance DESC"
  },
  {
    id: "rw-med-26",
    question: "How many debit and credit transactions are there?",
    schema: "finance",
    difficulty: "medium",
    category: "group-by+count",
    goldSql: "SELECT type, COUNT(*) AS txn_count FROM transactions GROUP BY type ORDER BY type"
  },
  {
    id: "rw-med-27",
    question: "Show transactions over ₹100 recorded in 2024.",
    schema: "finance",
    difficulty: "medium",
    category: "multi-filter+date",
    goldSql:
      "SELECT id, account_id, amount, transacted_at FROM transactions WHERE amount > 100 AND transacted_at >= '2024-01-01' AND transacted_at < '2025-01-01' ORDER BY transacted_at"
  },
  {
    id: "rw-med-28",
    question: "Which account type has the highest total balance?",
    schema: "finance",
    difficulty: "medium",
    category: "group-by+aggregate+top",
    goldSql:
      "SELECT type, SUM(balance) AS total_balance FROM accounts GROUP BY type ORDER BY total_balance DESC LIMIT 1"
  },
  {
    id: "rw-med-29",
    question: "Find accounts opened before 2020.",
    schema: "finance",
    difficulty: "medium",
    category: "date-filter",
    goldSql:
      "SELECT name, type, opened_date FROM accounts WHERE opened_date < '2020-01-01' ORDER BY opened_date"
  },
  {
    id: "rw-med-30",
    question: "Calculate the average transaction amount per account type.",
    schema: "finance",
    difficulty: "medium",
    category: "join+group-by+aggregate",
    goldSql:
      "SELECT a.type, AVG(t.amount) AS avg_amount, COUNT(*) AS txn_count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.type ORDER BY a.type"
  },

  /* ============================ HARD (30) ============================ */
  // ---- hr ----
  {
    id: "rw-hard-01",
    question: "Find employees earning more than the average salary in their department.",
    schema: "hr",
    difficulty: "hard",
    category: "window+filter",
    goldSql:
      "SELECT name, department_id, salary, dept_avg FROM (SELECT e.name, e.department_id, e.salary, AVG(e.salary) OVER (PARTITION BY e.department_id) AS dept_avg FROM employees e) WHERE salary > dept_avg ORDER BY department_id, salary DESC"
  },
  {
    id: "rw-hard-02",
    question: "Rank employees by salary within each department.",
    schema: "hr",
    difficulty: "hard",
    category: "window+rank",
    goldSql:
      "SELECT e.name, d.name AS department, e.salary, RANK() OVER (PARTITION BY e.department_id ORDER BY e.salary DESC) AS salary_rank FROM employees e JOIN departments d ON e.department_id = d.id ORDER BY e.department_id, salary_rank, e.name"
  },
  {
    id: "rw-hard-03",
    question: "Find the second-highest paid employee in each department.",
    schema: "hr",
    difficulty: "hard",
    category: "window+top-n-per-group",
    goldSql:
      "SELECT e.name, d.name AS department, e.salary FROM (SELECT e.name, e.department_id, e.salary, ROW_NUMBER() OVER (PARTITION BY e.department_id ORDER BY e.salary DESC, e.id) AS rn FROM employees e) e JOIN departments d ON e.department_id = d.id WHERE e.rn = 2 ORDER BY d.name"
  },
  {
    id: "rw-hard-04",
    question: "Show departments where the average salary exceeds ₹80,000.",
    schema: "hr",
    difficulty: "hard",
    category: "group-by+having+currency",
    goldSql:
      "SELECT d.name AS department, AVG(e.salary) AS avg_salary FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name HAVING AVG(e.salary) > 80000 ORDER BY avg_salary DESC"
  },
  {
    id: "rw-hard-05",
    question: "Find employees who manage at least one other employee.",
    schema: "hr",
    difficulty: "hard",
    category: "self-join+having",
    goldSql:
      "SELECT m.name AS manager, COUNT(e.id) AS reports FROM employees m JOIN employees e ON e.manager_id = m.id GROUP BY m.name ORDER BY m.name"
  },
  {
    id: "rw-hard-06",
    question: "Calculate each department's share of the total salary budget as a percentage.",
    schema: "hr",
    difficulty: "hard",
    category: "window+percentage",
    goldSql:
      "SELECT d.name AS department, SUM(e.salary) AS dept_salary, ROUND(100.0 * SUM(e.salary) / SUM(SUM(e.salary)) OVER (), 2) AS pct_of_total FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name ORDER BY dept_salary DESC"
  },
  {
    id: "rw-hard-07",
    question: "Find employees who have never been assigned to a project.",
    schema: "hr",
    difficulty: "hard",
    category: "anti-join",
    goldSql:
      "SELECT e.name FROM employees e LEFT JOIN employee_projects ep ON e.id = ep.employee_id WHERE ep.employee_id IS NULL ORDER BY e.name"
  },
  // ---- ecommerce ----
  {
    id: "rw-hard-08",
    question: "Find customers who placed orders in at least 3 different months.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "group-by+having+date",
    goldSql:
      "SELECT c.name AS customer, COUNT(DISTINCT strftime('%Y-%m', o.order_date)) AS months_ordered FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name HAVING months_ordered >= 3 ORDER BY c.name"
  },
  {
    id: "rw-hard-09",
    question: "Find the top-selling product by total revenue.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "join+group-by+top",
    goldSql:
      "SELECT p.name AS product, SUM(oi.quantity * oi.unit_price) AS revenue FROM order_items oi JOIN products p ON oi.product_id = p.id GROUP BY p.name ORDER BY revenue DESC, p.name LIMIT 1"
  },
  {
    id: "rw-hard-10",
    question: "Calculate total order revenue for each month of 2024.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "group-by+date-trunc",
    goldSql:
      "SELECT strftime('%Y-%m', order_date) AS month, SUM(total) AS monthly_revenue, COUNT(*) AS order_count FROM orders GROUP BY month ORDER BY month"
  },
  {
    id: "rw-hard-11",
    question: "Find products whose stock is below the average stock level.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "subquery+filter",
    goldSql:
      "SELECT name, stock FROM products WHERE stock < (SELECT AVG(stock) FROM products) ORDER BY stock"
  },
  {
    id: "rw-hard-12",
    question: "Show customers whose total spending exceeds the average customer spending.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "subquery+having",
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS total_spent FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name HAVING SUM(o.total) > (SELECT AVG(subtotal) FROM (SELECT SUM(o2.total) AS subtotal FROM orders o2 GROUP BY o2.customer_id)) ORDER BY total_spent DESC"
  },
  {
    id: "rw-hard-13",
    question: "Find orders containing products from at least two different categories.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "join+group-by+having",
    goldSql:
      "SELECT o.id AS order_id, COUNT(DISTINCT p.category) AS categories FROM orders o JOIN order_items oi ON o.id = oi.order_id JOIN products p ON oi.product_id = p.id GROUP BY o.id HAVING categories >= 2 ORDER BY o.id"
  },
  {
    id: "rw-hard-14",
    question: "Calculate each customer's percentage share of total order value.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "window+percentage",
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS total_spent, ROUND(100.0 * SUM(o.total) / SUM(SUM(o.total)) OVER (), 2) AS pct_of_total FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name ORDER BY total_spent DESC"
  },
  {
    id: "rw-hard-15",
    question: "Find products that have never been ordered.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "anti-join+empty",
    goldSql:
      "SELECT p.name FROM products p LEFT JOIN order_items oi ON p.id = oi.product_id WHERE oi.product_id IS NULL ORDER BY p.name"
  },
  // ---- university ----
  {
    id: "rw-hard-16",
    question: "Find students enrolled in courses across all five departments.",
    schema: "university",
    difficulty: "hard",
    category: "join+group-by+having",
    goldSql:
      "SELECT s.name AS student, COUNT(DISTINCT c.department) AS departments FROM students s JOIN enrollments e ON s.id = e.student_id JOIN courses c ON e.course_id = c.id GROUP BY s.name HAVING departments = 5 ORDER BY s.name"
  },
  {
    id: "rw-hard-17",
    question:
      "Identify students whose GPA is above the average GPA of students from the same country.",
    schema: "university",
    difficulty: "hard",
    category: "window+filter",
    goldSql:
      "SELECT name, country, gpa, country_avg FROM (SELECT s.name, s.country, s.gpa, AVG(s.gpa) OVER (PARTITION BY s.country) AS country_avg FROM students s) WHERE gpa > country_avg ORDER BY country, gpa DESC"
  },
  {
    id: "rw-hard-18",
    question: "Find courses with more enrollments in Fall 2024 than in Fall 2023.",
    schema: "university",
    difficulty: "hard",
    category: "conditional-aggregation",
    goldSql:
      "SELECT c.name AS course, SUM(CASE WHEN e.semester = 'Fall 2024' THEN 1 ELSE 0 END) AS fall2024, SUM(CASE WHEN e.semester = 'Fall 2023' THEN 1 ELSE 0 END) AS fall2023 FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name HAVING fall2024 > fall2023 ORDER BY c.name"
  },
  {
    id: "rw-hard-19",
    question: "Show the top 3 students by GPA in each country.",
    schema: "university",
    difficulty: "hard",
    category: "window+top-n-per-group",
    goldSql:
      "SELECT name, country, gpa, rn FROM (SELECT name, country, gpa, ROW_NUMBER() OVER (PARTITION BY country ORDER BY gpa DESC, id) AS rn FROM students WHERE gpa IS NOT NULL) WHERE rn <= 3 ORDER BY country, rn"
  },
  {
    id: "rw-hard-20",
    question: "Show students who got at least one A grade.",
    schema: "university",
    difficulty: "hard",
    category: "join+group-by+having",
    goldSql:
      "SELECT s.name, COUNT(*) AS a_grades FROM students s JOIN enrollments e ON s.id = e.student_id WHERE e.grade = 'A' GROUP BY s.name ORDER BY s.name"
  },
  {
    id: "rw-hard-21",
    question: "Find enrollments that reference courses which do not exist.",
    schema: "university",
    difficulty: "hard",
    category: "anti-join",
    goldSql:
      "SELECT e.id AS enrollment_id, e.student_id, e.course_id FROM enrollments e LEFT JOIN courses c ON e.course_id = c.id WHERE c.id IS NULL"
  },
  {
    id: "rw-hard-22",
    question: "Calculate the total credits enrolled per semester.",
    schema: "university",
    difficulty: "hard",
    category: "join+group-by+aggregate",
    goldSql:
      "SELECT e.semester, COUNT(*) AS enrollment_count, SUM(c.credits) AS total_credits FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY e.semester ORDER BY e.semester"
  },
  // ---- finance ----
  {
    id: "rw-hard-23",
    question: "Find accounts whose balance exceeds the average account balance.",
    schema: "finance",
    difficulty: "hard",
    category: "subquery+filter",
    goldSql:
      "SELECT name, type, balance FROM accounts WHERE balance > (SELECT AVG(balance) FROM accounts) ORDER BY balance DESC"
  },
  {
    id: "rw-hard-24",
    question: "Calculate the running total of transaction amounts per account ordered by date.",
    schema: "finance",
    difficulty: "hard",
    category: "window+running-total",
    ordered: true,
    goldSql:
      "SELECT t.account_id, t.transacted_at, t.amount, SUM(t.amount) OVER (PARTITION BY t.account_id ORDER BY t.transacted_at, t.id ROWS UNBOUNDED PRECEDING) AS running_total FROM transactions t ORDER BY t.account_id, t.transacted_at, t.id"
  },
  {
    id: "rw-hard-25",
    question: "Find accounts with more debit volume than credit volume.",
    schema: "finance",
    difficulty: "hard",
    category: "conditional-aggregation+having",
    goldSql:
      "SELECT a.name AS account, SUM(CASE WHEN t.type = 'debit' THEN t.amount ELSE 0 END) AS debit_total, SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE 0 END) AS credit_total FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name HAVING debit_total > credit_total ORDER BY a.name"
  },
  {
    id: "rw-hard-26",
    question: "Identify the top 3 accounts by transaction count.",
    schema: "finance",
    difficulty: "hard",
    category: "join+group-by+top-n",
    ordered: true,
    goldSql:
      "SELECT a.name AS account, COUNT(t.id) AS txn_count FROM accounts a JOIN transactions t ON a.id = t.account_id GROUP BY a.name ORDER BY txn_count DESC, a.name LIMIT 3"
  },
  {
    id: "rw-hard-27",
    question: "Find the month with the highest total transaction volume.",
    schema: "finance",
    difficulty: "hard",
    category: "group-by+date-trunc+top",
    goldSql:
      "SELECT strftime('%Y-%m', transacted_at) AS month, SUM(amount) AS total_volume FROM transactions GROUP BY month ORDER BY total_volume DESC LIMIT 1"
  },
  {
    id: "rw-hard-28",
    question: "Compare total debits versus total credits across all accounts.",
    schema: "finance",
    difficulty: "hard",
    category: "conditional-aggregation",
    goldSql:
      "SELECT SUM(CASE WHEN type = 'debit' THEN amount ELSE 0 END) AS total_debits, SUM(CASE WHEN type = 'credit' THEN amount ELSE 0 END) AS total_credits, COUNT(*) AS txn_count FROM transactions"
  },
  {
    id: "rw-hard-29",
    question: "Find accounts that have both debit and credit transactions.",
    schema: "finance",
    difficulty: "hard",
    category: "join+group-by+having",
    goldSql:
      "SELECT a.name AS account, COUNT(DISTINCT t.type) AS txn_types, COUNT(*) AS txn_count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name HAVING txn_types = 2 ORDER BY a.name"
  },
  {
    id: "rw-hard-30",
    question: "Calculate each account's average transaction amount.",
    schema: "finance",
    difficulty: "hard",
    category: "join+group-by+aggregate",
    goldSql:
      "SELECT a.name AS account, AVG(t.amount) AS avg_amount, COUNT(*) AS txn_count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name ORDER BY a.name"
  },

  /* ============================ MONGODB (6) ============================ */
  {
    id: "rw-mongo-01",
    question: "Find accounts with a balance above 50000.",
    schema: "finance",
    difficulty: "easy",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "accounts",
      filter: { balance: { $gt: 50000 } },
      limit: 100
    },
    goldSql: "db.accounts.find({ balance: { $gt: 50000 } }).limit(100)"
  },
  {
    id: "rw-mongo-02",
    question: "Find customers from India.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "customers",
      filter: { country: "India" },
      limit: 100
    },
    goldSql: "db.customers.find({ country: 'India' }).limit(100)"
  },
  {
    id: "rw-mongo-03",
    question: "Show the top 5 products by price.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "mongo-find-sort",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "products",
      sort: { price: -1 },
      limit: 5
    },
    goldSql: "db.products.find({}).sort({ price: -1 }).limit(5)"
  },
  {
    id: "rw-mongo-04",
    question: "Count transactions per account.",
    schema: "finance",
    difficulty: "medium",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "transactions",
      pipeline: [
        { $group: { _id: "$account_id", txn_count: { $sum: 1 } } },
        { $sort: { txn_count: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.transactions.aggregate([{ $group: { _id: '$account_id', txn_count: { $sum: 1 } } }, { $sort: { txn_count: -1 } }, { $limit: 100 }])"
  },
  {
    id: "rw-mongo-05",
    question: "What is the total order value per status?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "orders",
      pipeline: [
        { $group: { _id: "$status", total_value: { $sum: "$total" }, order_count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.orders.aggregate([{ $group: { _id: '$status', total_value: { $sum: '$total' }, order_count: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $limit: 100 }])"
  },
  {
    id: "rw-mongo-06",
    question: "Find students with a GPA above 3.5.",
    schema: "university",
    difficulty: "medium",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "students",
      filter: { gpa: { $gt: 3.5 } },
      projection: { name: 1, gpa: 1 },
      limit: 100
    },
    goldSql: "db.students.find({ gpa: { $gt: 3.5 } }, { name: 1, gpa: 1 }).limit(100)"
  }
];
