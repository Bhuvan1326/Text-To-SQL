import type { ExecCase } from "./exec-cases.js";

export const EXEC_CASES_PHASE15: ExecCase[] = [
  {
    id: "uni-easy-01",
    question: "How many students are enrolled?",
    schema: "university",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM students"
  },
  {
    id: "uni-easy-02",
    question: "List the names and GPAs of all students.",
    schema: "university",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, gpa FROM students"
  },
  {
    id: "uni-easy-03",
    question: "How many courses does the university offer?",
    schema: "university",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM courses"
  },
  {
    id: "uni-easy-04",
    question: "What is the average GPA of all students?",
    schema: "university",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT AVG(gpa) AS avg_gpa FROM students"
  },
  {
    id: "uni-easy-05",
    question: "Show the 5 students with the highest GPA.",
    schema: "university",
    difficulty: "easy",
    category: "top-n",
    ordered: true,
    goldSql: "SELECT name, gpa FROM students ORDER BY gpa DESC, id LIMIT 5",
    goldSqlByDialect: {
      mssql: "SELECT TOP 5 name, gpa FROM students ORDER BY gpa DESC, id",
      oracle: "SELECT name, gpa FROM students ORDER BY gpa DESC, id FETCH FIRST 5 ROWS ONLY"
    }
  },
  {
    id: "uni-easy-06",
    question: "How many enrollments are there in total?",
    schema: "university",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM enrollments"
  },
  {
    id: "uni-easy-07",
    question: "List all course names and their departments.",
    schema: "university",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, department FROM courses"
  },
  {
    id: "uni-easy-08",
    question: "What is the max GPA of any student?",
    schema: "university",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT MAX(gpa) AS max_gpa FROM students"
  },
  {
    id: "uni-easy-09",
    question: "What is the min credits for a course?",
    schema: "university",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT MIN(credits) AS min_credits FROM courses"
  },
  {
    id: "uni-easy-10",
    question: "How many students are from India?",
    schema: "university",
    difficulty: "easy",
    category: "filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM students WHERE country = 'India'"
  },
  {
    id: "uni-easy-11",
    question: "List the distinct countries students come from.",
    schema: "university",
    difficulty: "easy",
    category: "distinct",
    goldSql: "SELECT DISTINCT country FROM students"
  },
  {
    id: "uni-easy-12",
    question: "List course names in the Computer Science department.",
    schema: "university",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT name, department FROM courses WHERE department = 'Computer Science'"
  },
  {
    id: "uni-easy-13",
    question: "How many students have a GPA above 3.5?",
    schema: "university",
    difficulty: "easy",
    category: "filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM students WHERE gpa > 3.5"
  },
  {
    id: "uni-easy-14",
    question: "List students from Berlin.",
    schema: "university",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM students WHERE city = 'Berlin'"
  },
  {
    id: "uni-med-01",
    question: "How many enrollments does each course have?",
    schema: "university",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT c.name AS course, COUNT(*) AS count FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name ORDER BY count DESC"
  },
  {
    id: "uni-med-02",
    question: "How many enrollments are there in each semester?",
    schema: "university",
    difficulty: "medium",
    category: "group-by",
    goldSql:
      "SELECT semester, COUNT(*) AS count FROM enrollments GROUP BY semester ORDER BY count DESC"
  },
  {
    id: "uni-med-03",
    question: "What is the average GPA of students in each country?",
    schema: "university",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql:
      "SELECT country, AVG(gpa) AS avg_gpa FROM students GROUP BY country ORDER BY avg_gpa DESC"
  },
  {
    id: "uni-med-04",
    question: "Which courses have more than 10 enrollments?",
    schema: "university",
    difficulty: "medium",
    category: "group-by+having",
    goldSql:
      "SELECT c.name AS course, COUNT(*) AS count FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name HAVING COUNT(*) > 10 ORDER BY count DESC"
  },
  {
    id: "uni-med-05",
    question: "How many enrollments does each student have?",
    schema: "university",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT s.name AS student, COUNT(*) AS count FROM enrollments e JOIN students s ON e.student_id = s.id GROUP BY s.name ORDER BY count DESC"
  },
  {
    id: "uni-med-06",
    question: "List enrollments with student name, course name, semester and grade.",
    schema: "university",
    difficulty: "medium",
    category: "multi-join",
    goldSql:
      "SELECT e.semester, e.grade, s.name AS student, c.name AS course FROM enrollments e JOIN students s ON e.student_id = s.id JOIN courses c ON e.course_id = c.id"
  },
  {
    id: "uni-med-07",
    question: "Show students with GPA between 3 and 4.",
    schema: "university",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT * FROM students WHERE gpa BETWEEN 3 AND 4"
  },
  {
    id: "uni-med-08",
    question: "List courses whose name is like '%Algebra%'.",
    schema: "university",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT name FROM courses WHERE name LIKE '%Algebra%'"
  },
  {
    id: "uni-med-09",
    question: "How many students enrolled before 2022?",
    schema: "university",
    difficulty: "medium",
    category: "date-filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM students WHERE enrollment_date < '2022-01-01'"
  },
  {
    id: "uni-med-10",
    question: "What is the total credits across all courses?",
    schema: "university",
    difficulty: "medium",
    category: "aggregate",
    goldSql: "SELECT SUM(credits) AS sum_credits FROM courses"
  },
  {
    id: "uni-med-11",
    question: "Show the average credits for a course.",
    schema: "university",
    difficulty: "medium",
    category: "aggregate",
    goldSql: "SELECT AVG(credits) AS avg_credits FROM courses"
  },
  {
    id: "uni-med-12",
    question: "List students in Tokyo or Osaka.",
    schema: "university",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT * FROM students WHERE city IN ('Tokyo','Osaka')"
  },
  {
    id: "uni-hard-01",
    question: "Rank students by GPA within each country.",
    schema: "university",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT name, country, gpa, ROW_NUMBER() OVER (PARTITION BY country ORDER BY gpa DESC, id) AS rank FROM students"
  },
  {
    id: "uni-hard-02",
    question: "List enrollments for each student, next to the previous grade, plus student name.",
    schema: "university",
    difficulty: "hard",
    category: "window+join",
    goldSql:
      "SELECT e.grade, s.name AS student, LAG(e.grade) OVER (PARTITION BY e.student_id ORDER BY e.enrolled_date, e.id) AS lag_value FROM enrollments e JOIN students s ON e.student_id = s.id"
  },
  {
    id: "uni-hard-03",
    question: "Which students have a GPA above the average?",
    schema: "university",
    difficulty: "hard",
    category: "scalar-subquery",
    goldSql: "SELECT * FROM students WHERE gpa > (SELECT AVG(gpa) FROM students)"
  },
  {
    id: "uni-hard-04",
    question: "List students who have enrollments.",
    schema: "university",
    difficulty: "hard",
    category: "exists",
    goldSql:
      "SELECT * FROM students WHERE EXISTS (SELECT 1 FROM enrollments WHERE enrollments.student_id = students.id)"
  },
  {
    id: "uni-hard-05",
    question:
      "Group courses into credit bands: advanced above 3 credits, standard up to 3 credits, and count each band.",
    schema: "university",
    difficulty: "hard",
    category: "case",
    goldSql:
      "SELECT CASE WHEN credits > 3 THEN 'advanced' WHEN credits <= 3 THEN 'standard' ELSE 'other' END AS category, COUNT(*) AS count FROM courses GROUP BY CASE WHEN credits > 3 THEN 'advanced' WHEN credits <= 3 THEN 'standard' ELSE 'other' END"
  },
  {
    id: "uni-hard-06",
    question: "Show the running total of enrollments ordered by enrolled date.",
    schema: "university",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT SUM(1) OVER (ORDER BY enrolled_date, id ROWS UNBOUNDED PRECEDING) AS running_total FROM enrollments"
  },
  {
    id: "uni-hard-07",
    question: "List the previous semester's grade for each enrollment ordered by enrolled date.",
    schema: "university",
    difficulty: "hard",
    category: "window-lag",
    goldSql: "SELECT LAG(grade) OVER (ORDER BY enrolled_date, id) AS lag_value FROM enrollments"
  },
  {
    id: "uni-hard-08",
    question: "Students from India UNION students from Japan.",
    schema: "university",
    difficulty: "hard",
    category: "set-op",
    goldSql:
      "SELECT * FROM students WHERE country = 'India' UNION SELECT * FROM students WHERE country = 'Japan'"
  },
  {
    id: "uni-expert-01",
    question: "Show each student's name next to their city average GPA.",
    schema: "university",
    difficulty: "expert",
    category: "window-peer-avg",
    goldSql: "SELECT name, city, gpa, AVG(gpa) OVER (PARTITION BY city) AS avg_gpa FROM students"
  },
  {
    id: "uni-expert-02",
    question: "Show the moving average of student GPAs ordered by enrollment date.",
    schema: "university",
    difficulty: "expert",
    category: "window-moving-avg",
    goldSql:
      "SELECT AVG(gpa) OVER (ORDER BY enrollment_date, id ROWS UNBOUNDED PRECEDING) AS moving_avg FROM students"
  },
  {
    id: "uni-expert-03",
    question: "For every course, how many enrollments are there?",
    schema: "university",
    difficulty: "expert",
    category: "group-by+join (paraphrase)",
    goldSql:
      "SELECT c.name AS course, COUNT(*) AS count FROM enrollments e JOIN courses c ON e.course_id = c.id GROUP BY c.name ORDER BY count DESC"
  },
  {
    id: "uni-expert-04",
    question: "List students enrolled in 2024 who also have a GPA above 3.5.",
    schema: "university",
    difficulty: "expert",
    category: "multi-condition",
    goldSql: "SELECT * FROM students WHERE enrollment_date >= '2024-01-01' AND gpa > 3.5"
  },
  {
    id: "fin-easy-01",
    question: "How many accounts are there?",
    schema: "finance",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM accounts"
  },
  {
    id: "fin-easy-02",
    question: "How many transactions were recorded?",
    schema: "finance",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM transactions"
  },
  {
    id: "fin-easy-03",
    question: "What is the total balance across all accounts?",
    schema: "finance",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT SUM(balance) AS sum_balance FROM accounts"
  },
  {
    id: "fin-easy-04",
    question: "What is the max balance of any account?",
    schema: "finance",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT MAX(balance) AS max_balance FROM accounts"
  },
  {
    id: "fin-easy-05",
    question: "Show checking accounts.",
    schema: "finance",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM accounts WHERE type = 'checking'"
  },
  {
    id: "fin-easy-06",
    question: "List credit transactions.",
    schema: "finance",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM transactions WHERE type = 'credit'"
  },
  {
    id: "fin-easy-07",
    question: "How many debit transactions are there?",
    schema: "finance",
    difficulty: "easy",
    category: "filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM transactions WHERE type = 'debit'"
  },
  {
    id: "fin-easy-08",
    question: "Show transactions over 100.",
    schema: "finance",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM transactions WHERE amount > 100"
  },
  {
    id: "fin-easy-09",
    question: "How many transactions happened in 2024?",
    schema: "finance",
    difficulty: "easy",
    category: "date-filter+count",
    goldSql:
      "SELECT COUNT(*) AS count FROM transactions WHERE transacted_at >= '2024-01-01' AND transacted_at <= '2024-12-31'"
  },
  {
    id: "fin-easy-10",
    question: "What is the average transaction amount?",
    schema: "finance",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT AVG(amount) AS avg_amount FROM transactions"
  },
  {
    id: "fin-easy-11",
    question: "List the 3 accounts with the highest balance.",
    schema: "finance",
    difficulty: "easy",
    category: "top-n",
    ordered: true,
    goldSql: "SELECT name, balance FROM accounts ORDER BY balance DESC, id LIMIT 3",
    goldSqlByDialect: {
      mssql: "SELECT TOP 3 name, balance FROM accounts ORDER BY balance DESC, id",
      oracle: "SELECT name, balance FROM accounts ORDER BY balance DESC, id FETCH FIRST 3 ROWS ONLY"
    }
  },
  {
    id: "fin-easy-12",
    question: "Show savings accounts.",
    schema: "finance",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM accounts WHERE type = 'savings'"
  },
  {
    id: "fin-med-01",
    question: "How many transactions does each account have?",
    schema: "finance",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT a.name AS account, COUNT(*) AS count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name ORDER BY count DESC"
  },
  {
    id: "fin-med-02",
    question: "What is the total transaction amount per account?",
    schema: "finance",
    difficulty: "medium",
    category: "group-by+aggregate+join",
    goldSql:
      "SELECT a.name AS account, SUM(t.amount) AS sum_amount FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name ORDER BY sum_amount DESC"
  },
  {
    id: "fin-med-03",
    question: "For each account, what is the total debit transaction amount?",
    schema: "finance",
    difficulty: "medium",
    category: "group-by+filter+join",
    goldSql:
      "SELECT a.name AS account, SUM(t.amount) AS sum_amount FROM transactions t JOIN accounts a ON t.account_id = a.id WHERE t.type = 'debit' GROUP BY a.name ORDER BY sum_amount DESC"
  },
  {
    id: "fin-med-04",
    question: "Show accounts with more than 5 transactions.",
    schema: "finance",
    difficulty: "medium",
    category: "group-by+having",
    goldSql:
      "SELECT a.name AS account, COUNT(*) AS count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name HAVING COUNT(*) > 5 ORDER BY count DESC"
  },
  {
    id: "fin-med-05",
    question: "List transactions with amount between 50 and 200.",
    schema: "finance",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT * FROM transactions WHERE amount BETWEEN 50 AND 200"
  },
  {
    id: "fin-med-06",
    question: "How many credit transactions happened in 2024?",
    schema: "finance",
    difficulty: "medium",
    category: "multi-condition",
    goldSql:
      "SELECT COUNT(*) AS count FROM transactions WHERE type = 'credit' AND transacted_at >= '2024-01-01' AND transacted_at <= '2024-12-31'"
  },
  {
    id: "fin-med-07",
    question: "Show the average balance of savings accounts.",
    schema: "finance",
    difficulty: "medium",
    category: "aggregate+filter",
    goldSql: "SELECT AVG(balance) AS avg_balance FROM accounts WHERE type = 'savings'"
  },
  {
    id: "fin-med-08",
    question: "List transactions in January 2024.",
    schema: "finance",
    difficulty: "medium",
    category: "date-filter",
    goldSql:
      "SELECT * FROM transactions WHERE transacted_at >= '2024-01-01' AND transacted_at <= '2024-01-31'"
  },
  {
    id: "fin-med-09",
    question: "What is the total amount of credit transactions?",
    schema: "finance",
    difficulty: "medium",
    category: "aggregate+filter",
    goldSql: "SELECT SUM(amount) AS sum_amount FROM transactions WHERE type = 'credit'"
  },
  {
    id: "fin-med-10",
    question: "Show the min and max transaction amounts.",
    schema: "finance",
    difficulty: "medium",
    category: "multi-aggregate",
    goldSql: "SELECT MIN(amount) AS min_amount, MAX(amount) AS max_amount FROM transactions"
  },
  {
    id: "fin-hard-01",
    question: "Rank accounts by balance within each account type.",
    schema: "finance",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT name, type, balance, ROW_NUMBER() OVER (PARTITION BY type ORDER BY balance DESC, id) AS rank FROM accounts"
  },
  {
    id: "fin-hard-02",
    question: "Show each account's name next to its average transaction amount.",
    schema: "finance",
    difficulty: "hard",
    category: "window+join",
    goldSql:
      "SELECT a.name AS account, AVG(t.amount) OVER (PARTITION BY a.id) AS avg_amount FROM accounts a JOIN transactions t ON t.account_id = a.id"
  },
  {
    id: "fin-hard-03",
    question: "Which accounts have a balance above the average?",
    schema: "finance",
    difficulty: "hard",
    category: "scalar-subquery",
    goldSql: "SELECT * FROM accounts WHERE balance > (SELECT AVG(balance) FROM accounts)"
  },
  {
    id: "fin-hard-04",
    question: "List accounts that have a credit transaction and also a debit transaction.",
    schema: "finance",
    difficulty: "hard",
    category: "correlated-exists",
    goldSql:
      "SELECT * FROM accounts WHERE EXISTS (SELECT 1 FROM transactions WHERE transactions.account_id = accounts.id AND transactions.type = 'credit') AND EXISTS (SELECT 1 FROM transactions WHERE transactions.account_id = accounts.id AND transactions.type = 'debit')"
  },
  {
    id: "fin-hard-05",
    question: "Show the running total of transaction amounts ordered by transacted date.",
    schema: "finance",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT SUM(amount) OVER (ORDER BY transacted_at, id ROWS UNBOUNDED PRECEDING) AS running_total FROM transactions"
  },
  {
    id: "fin-hard-06",
    question: "How many transactions are there per type?",
    schema: "finance",
    difficulty: "hard",
    category: "group-by",
    goldSql: "SELECT type, COUNT(*) AS count FROM transactions GROUP BY type ORDER BY count DESC"
  },
  {
    id: "fin-hard-07",
    question: "List transactions with the previous transaction's amount for each account.",
    schema: "finance",
    difficulty: "hard",
    category: "window-lag",
    goldSql:
      "SELECT LAG(amount) OVER (PARTITION BY account_id ORDER BY transacted_at, id) AS lag_value FROM transactions"
  },
  {
    id: "fin-hard-08",
    question: "Show checking accounts UNION savings accounts.",
    schema: "finance",
    difficulty: "hard",
    category: "set-op",
    goldSql:
      "SELECT * FROM accounts WHERE type = 'checking' UNION SELECT * FROM accounts WHERE type = 'savings'"
  },
  {
    id: "fin-expert-01",
    question: "For each account show how many transactions it has.",
    schema: "finance",
    difficulty: "expert",
    category: "group-by+join (paraphrase)",
    goldSql:
      "SELECT a.name AS account, COUNT(*) AS count FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name ORDER BY count DESC"
  },
  {
    id: "fin-expert-02",
    question: "Show the moving average of transaction amounts ordered by transacted date.",
    schema: "finance",
    difficulty: "expert",
    category: "window-moving-avg",
    goldSql:
      "SELECT AVG(amount) OVER (ORDER BY transacted_at, id ROWS UNBOUNDED PRECEDING) AS moving_avg FROM transactions"
  },
  {
    id: "fin-expert-03",
    question: "List credit transactions in 2024 with amount above 200.",
    schema: "finance",
    difficulty: "expert",
    category: "multi-condition",
    goldSql:
      "SELECT * FROM transactions WHERE type = 'credit' AND transacted_at >= '2024-01-01' AND transacted_at <= '2024-12-31' AND amount > 200"
  },
  {
    id: "fin-expert-04",
    question: "Show the top 2 accounts by total transaction amount.",
    schema: "finance",
    difficulty: "expert",
    category: "group+top-n",
    goldSql:
      "SELECT a.name AS account, SUM(t.amount) AS sum_amount FROM transactions t JOIN accounts a ON t.account_id = a.id GROUP BY a.name ORDER BY sum_amount DESC LIMIT 2"
  },
  {
    id: "ec2-easy-01",
    question: "How many payments were recorded?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM payments"
  },
  {
    id: "ec2-easy-02",
    question: "What is the total payment amount?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT SUM(amount) AS sum_amount FROM payments"
  },
  {
    id: "ec2-easy-03",
    question: "Show payments with method 'card'.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM payments WHERE method = 'card'"
  },
  {
    id: "ec2-easy-04",
    question: "How many completed payments are there?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM payments WHERE status = 'completed'"
  },
  {
    id: "ec2-easy-05",
    question: "List payments with status 'pending'.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "filter",
    goldSql: "SELECT * FROM payments WHERE status = 'pending'"
  },
  {
    id: "ec2-easy-06",
    question: "Show the max payment amount.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT MAX(amount) AS max_amount FROM payments"
  },
  {
    id: "ec2-easy-07",
    question: "How many promotions are active?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "count-empty",
    goldSql: "SELECT COUNT(*) AS count FROM promotions"
  },
  {
    id: "ec2-easy-08",
    question: "What is the average payment amount?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT AVG(amount) AS avg_amount FROM payments"
  },
  {
    id: "ec2-med-01",
    question: "How many payments are there in each status?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by",
    goldSql: "SELECT status, COUNT(*) AS count FROM payments GROUP BY status ORDER BY count DESC"
  },
  {
    id: "ec2-med-02",
    question: "What is the total payment amount per method?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql:
      "SELECT method, SUM(amount) AS sum_amount FROM payments GROUP BY method ORDER BY sum_amount DESC"
  },
  {
    id: "ec2-med-03",
    question: "Show payments with amount over 150.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT * FROM payments WHERE amount > 150"
  },
  {
    id: "ec2-med-04",
    question: "List payments made in March 2024.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "date-filter",
    goldSql: "SELECT * FROM payments WHERE paid_date >= '2024-03-01' AND paid_date <= '2024-03-31'"
  },
  {
    id: "ec2-med-05",
    question: "How many payments does each order have?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by",
    goldSql:
      "SELECT order_id, COUNT(*) AS count FROM payments GROUP BY order_id ORDER BY count DESC"
  },
  {
    id: "ec2-med-06",
    question: "Show the average payment amount by method.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by+aggregate",
    goldSql:
      "SELECT method, AVG(amount) AS avg_amount FROM payments GROUP BY method ORDER BY avg_amount DESC"
  },
  {
    id: "ec2-hard-01",
    question: "Show each customer's name with their total order amount and order count.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "multi-agg+join",
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS sum_total, COUNT(*) AS order_count FROM orders o JOIN customers c ON o.customer_id = c.id GROUP BY c.name"
  },
  {
    id: "ec2-hard-02",
    question: "Show the running total of payment amounts for each method, ordered by paid date.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT method, paid_date, amount, SUM(amount) OVER (PARTITION BY method ORDER BY paid_date, id ROWS UNBOUNDED PRECEDING) AS running_total FROM payments"
  },
  {
    id: "ec2-hard-03",
    question: "Show payments above the average payment amount.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "scalar-subquery",
    goldSql: "SELECT * FROM payments WHERE amount > (SELECT AVG(amount) FROM payments)"
  },
  {
    id: "ec2-expert-01",
    question: "Show the running total of payment amounts ordered by paid date.",
    schema: "ecommerce",
    difficulty: "expert",
    category: "window",
    goldSql:
      "SELECT SUM(amount) OVER (ORDER BY paid_date, id ROWS UNBOUNDED PRECEDING) AS running_total FROM payments"
  },
  {
    id: "hr2-easy-01",
    question: "How many employees have a manager?",
    schema: "hr",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM employees WHERE manager_id IS NOT NULL"
  },
  {
    id: "hr2-easy-02",
    question: "List employee names and their manager ids.",
    schema: "hr",
    difficulty: "easy",
    category: "projection",
    goldSql: "SELECT name, manager_id FROM employees"
  },
  {
    id: "hr2-med-01",
    question: "How many employees report to each manager?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by",
    goldSql:
      "SELECT manager_id, COUNT(*) AS count FROM employees WHERE manager_id IS NOT NULL GROUP BY manager_id ORDER BY count DESC"
  },
  {
    id: "hr2-med-02",
    question: "What is the average salary of employees with a manager?",
    schema: "hr",
    difficulty: "medium",
    category: "aggregate+filter",
    goldSql: "SELECT AVG(salary) AS avg_salary FROM employees WHERE manager_id IS NOT NULL"
  },
  {
    id: "mongo-easy-02",
    question: "Find students with GPA above 3.5.",
    schema: "university",
    difficulty: "easy",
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
  },
  {
    id: "mongo-easy-03",
    question: "List course names and credits.",
    schema: "university",
    difficulty: "easy",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "courses",
      projection: { name: 1, credits: 1 },
      limit: 100
    },
    goldSql: "db.courses.find({}, { name: 1, credits: 1 }).limit(100)"
  },
  {
    id: "mongo-easy-04",
    question: "Find accounts with balance below zero.",
    schema: "finance",
    difficulty: "easy",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "accounts",
      filter: { balance: { $lt: 0 } },
      limit: 100
    },
    goldSql: "db.accounts.find({ balance: { $lt: 0 } }).limit(100)"
  },
  {
    id: "mongo-easy-05",
    question: "Show the top 5 products by price.",
    schema: "ecommerce",
    difficulty: "easy",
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
    id: "mongo-med-02",
    question: "How many transactions does each account have?",
    schema: "finance",
    difficulty: "medium",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "transactions",
      pipeline: [
        {
          $lookup: {
            from: "accounts",
            localField: "account_id",
            foreignField: "id",
            as: "accounts"
          }
        },
        { $unwind: "$accounts" },
        { $group: { _id: "$accounts.name", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.transactions.aggregate([{ $lookup: { from: 'accounts', localField: 'account_id', foreignField: 'id', as: 'accounts' } }, { $unwind: '$accounts' }, { $group: { _id: '$accounts.name', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 100 }])"
  },
  {
    id: "mongo-med-03",
    question: "What is the total transaction amount per type?",
    schema: "finance",
    difficulty: "medium",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "transactions",
      pipeline: [
        { $group: { _id: "$type", sum_amount: { $sum: "$amount" } } },
        { $sort: { sum_amount: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.transactions.aggregate([{ $group: { _id: '$type', sum_amount: { $sum: '$amount' } } }, { $sort: { sum_amount: -1 } }, { $limit: 100 }])"
  },
  {
    id: "mongo-med-04",
    question: "How many payments are in each status?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "payments",
      pipeline: [
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.payments.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 100 }])"
  },
  {
    id: "mongo-med-05",
    question: "Show page 2 of students.",
    schema: "university",
    difficulty: "medium",
    category: "mongo-pagination",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "students",
      skip: 10,
      limit: 10
    },
    goldSql: "db.students.find({}).skip(10).limit(10)"
  },
  {
    id: "mongo-hard-02",
    question: "What is the total order amount for each customer, with customer names?",
    schema: "ecommerce",
    difficulty: "hard",
    category: "mongo-lookup",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "orders",
      pipeline: [
        {
          $lookup: {
            from: "customers",
            localField: "customer_id",
            foreignField: "id",
            as: "customers"
          }
        },
        { $unwind: "$customers" },
        { $group: { _id: "$customers.name", sum_total: { $sum: "$total" } } },
        { $sort: { sum_total: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.orders.aggregate([{ $lookup: { from: 'customers', localField: 'customer_id', foreignField: 'id', as: 'customers' } }, { $unwind: '$customers' }, { $group: { _id: '$customers.name', sum_total: { $sum: '$total' } } }, { $sort: { sum_total: -1 } }, { $limit: 100 }])"
  },
  {
    id: "mongo-hard-03",
    question: "How many enrollments does each course have with course names?",
    schema: "university",
    difficulty: "hard",
    category: "mongo-lookup",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "enrollments",
      pipeline: [
        {
          $lookup: { from: "courses", localField: "course_id", foreignField: "id", as: "courses" }
        },
        { $unwind: "$courses" },
        { $group: { _id: "$courses.name", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.enrollments.aggregate([{ $lookup: { from: 'courses', localField: 'course_id', foreignField: 'id', as: 'courses' } }, { $unwind: '$courses' }, { $group: { _id: '$courses.name', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 100 }])"
  },
  {
    id: "mongo-hard-04",
    question: "Count credit transactions.",
    schema: "finance",
    difficulty: "hard",
    category: "mongo-count",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "transactions",
      pipeline: [{ $match: { type: "credit" } }, { $count: "count" }]
    },
    goldSql: "db.transactions.aggregate([{ $match: { type: 'credit' } }, { $count: 'count' }])"
  },
  {
    id: "mongo-hard-05",
    question: "Show payments with amount over 150 sorted by amount.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "payments",
      filter: { amount: { $gt: 150 } },
      sort: { amount: -1 },
      limit: 100
    },
    goldSql: "db.payments.find({ amount: { $gt: 150 } }).sort({ amount: -1 }).limit(100)"
  },
  {
    id: "mongo-expert-01",
    question: "Show each student's name and their country's student count.",
    schema: "university",
    difficulty: "expert",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "students",
      pipeline: [
        { $group: { _id: "$country", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.students.aggregate([{ $group: { _id: '$country', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 100 }])"
  }
];
