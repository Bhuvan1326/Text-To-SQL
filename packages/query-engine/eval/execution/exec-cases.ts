import type { DialectId } from "@text-to-sql/shared";

import type { EvalDifficulty } from "../dataset.js";

import type { ExpectedResult } from "./compare.js";
import { EXEC_CASES_PHASE15 } from "./exec-cases-phase15.js";
import { EXEC_CASES_REALWORLD } from "./exec-cases-realworld.js";

export interface ExecCase {
  id: string;
  question: string;
  schema: "hr" | "ecommerce" | "university" | "finance";
  difficulty: EvalDifficulty;
  category: string;
  dialects?: DialectId[];
  mongo?: boolean;
  mongoSpec?: unknown;
  ordered?: boolean;
  expectStatus?: "success" | "needs_clarification";
  expectExecRejection?: boolean;
  goldSql?: string;
  goldSqlByDialect?: Partial<Record<DialectId, string>>;
}

export const EXEC_CASES: ExecCase[] = [
  {
    id: "hr-easy-01",
    question: "How many employees work in the Engineering department?",
    schema: "hr",
    difficulty: "easy",
    category: "filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM employees WHERE department_id = 1"
  },
  {
    id: "hr-easy-02",
    question: "List the names and hire dates of employees hired in 2023.",
    schema: "hr",
    difficulty: "easy",
    category: "date-filter",
    goldSql:
      "SELECT name, hire_date FROM employees WHERE hire_date >= '2023-01-01' AND hire_date < '2024-01-01'"
  },
  {
    id: "hr-easy-03",
    question: "Who are the top 5 highest paid employees?",
    schema: "hr",
    difficulty: "easy",
    category: "top-n",
    ordered: true,
    goldSql: "SELECT name, salary FROM employees ORDER BY salary DESC, id LIMIT 5",
    goldSqlByDialect: {
      mssql: "SELECT TOP 5 name, salary FROM employees ORDER BY salary DESC, id",
      oracle: "SELECT name, salary FROM employees ORDER BY salary DESC, id FETCH FIRST 5 ROWS ONLY"
    }
  },
  {
    id: "hr-easy-04",
    question: "What is the average salary of employees in the Sales department?",
    schema: "hr",
    difficulty: "easy",
    category: "aggregate+filter",
    goldSql: "SELECT AVG(salary) AS avg_salary FROM employees WHERE department_id = 2"
  },
  {
    id: "hr-easy-05",
    question: "How many employees are there in total?",
    schema: "hr",
    difficulty: "easy",
    category: "count",
    goldSql: "SELECT COUNT(*) AS count FROM employees"
  },
  {
    id: "hr-med-01",
    question: "How many employees are in each department?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by+join",
    goldSql:
      "SELECT d.name AS department, COUNT(e.id) AS employee_count FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name ORDER BY d.name",
    goldSqlByDialect: {
      mssql:
        "SELECT d.name AS department, COUNT(e.id) AS employee_count FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name ORDER BY d.name",
      oracle:
        "SELECT d.name AS department, COUNT(e.id) AS employee_count FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name ORDER BY d.name"
    }
  },
  {
    id: "hr-med-02",
    question: "Which departments have more than 3 employees?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by+having",
    goldSql:
      "SELECT d.name AS department, COUNT(e.id) AS employee_count FROM employees e JOIN departments d ON e.department_id = d.id GROUP BY d.name HAVING COUNT(e.id) > 3 ORDER BY d.name"
  },
  {
    id: "hr-med-03",
    question: "Show each employee's name along with their department name.",
    schema: "hr",
    difficulty: "medium",
    category: "join",
    goldSql:
      "SELECT e.name AS employee_name, d.name AS department FROM employees e JOIN departments d ON e.department_id = d.id ORDER BY e.name"
  },
  {
    id: "hr-med-04",
    question: "How many employees work in each city?",
    schema: "hr",
    difficulty: "medium",
    category: "group-by",
    goldSql: "SELECT city, COUNT(*) AS employee_count FROM employees GROUP BY city ORDER BY city"
  },
  {
    id: "hr-med-05",
    question: "Which employees were hired in 2024?",
    schema: "hr",
    difficulty: "medium",
    category: "date-filter",
    goldSql:
      "SELECT name, hire_date FROM employees WHERE hire_date >= '2024-01-01' AND hire_date < '2025-01-01'"
  },
  {
    id: "hr-med-06",
    question: "What is the total payroll across all employees?",
    schema: "hr",
    difficulty: "medium",
    category: "aggregate",
    goldSql: "SELECT SUM(salary) AS sum_salary FROM employees"
  },
  {
    id: "hr-hard-01",
    question: "Rank employees by salary within each department.",
    schema: "hr",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT name AS employee_name, ROW_NUMBER() OVER (PARTITION BY department_id ORDER BY salary DESC, id) AS rank FROM employees"
  },
  {
    id: "hr-hard-02",
    question: "Show the running total of salary ordered by hire date.",
    schema: "hr",
    difficulty: "hard",
    category: "window-running-total",
    ordered: true,
    goldSql:
      "SELECT name, hire_date, SUM(salary) OVER (ORDER BY hire_date, id ROWS UNBOUNDED PRECEDING) AS running_total FROM employees ORDER BY hire_date"
  },
  {
    id: "hr-hard-03",
    question:
      "Count employees in each salary band: low under 70000, medium from 70000 to 90000, high above 90000.",
    schema: "hr",
    difficulty: "hard",
    category: "case+group",
    goldSql:
      "SELECT CASE WHEN salary < 70000 THEN 'low' WHEN salary <= 90000 THEN 'medium' ELSE 'high' END AS category, COUNT(*) AS employee_count FROM employees GROUP BY 1",
    goldSqlByDialect: {
      mssql:
        "SELECT CASE WHEN salary < 70000 THEN 'low' WHEN salary <= 90000 THEN 'medium' ELSE 'high' END AS category, COUNT(*) AS employee_count FROM employees GROUP BY CASE WHEN salary < 70000 THEN 'low' WHEN salary <= 90000 THEN 'medium' ELSE 'high' END",
      oracle:
        "SELECT CASE WHEN salary < 70000 THEN 'low' WHEN salary <= 90000 THEN 'medium' ELSE 'high' END AS category, COUNT(*) AS employee_count FROM employees GROUP BY CASE WHEN salary < 70000 THEN 'low' WHEN salary <= 90000 THEN 'medium' ELSE 'high' END"
    }
  },
  {
    id: "hr-hard-04",
    question: "Which employees earn more than the average salary?",
    schema: "hr",
    difficulty: "hard",
    category: "scalar-subquery",
    goldSql:
      "SELECT name, salary FROM employees WHERE salary > (SELECT AVG(salary) FROM employees) ORDER BY salary DESC, id"
  },
  {
    id: "hr-expert-01",
    question: "Show each employee's salary next to their department's average salary.",
    schema: "hr",
    difficulty: "expert",
    category: "derived-table-join",
    goldSql:
      "SELECT e.name AS employee_name, e.salary, d.avg_salary FROM employees e JOIN (SELECT department_id, AVG(salary) AS avg_salary FROM employees GROUP BY department_id) d ON e.department_id = d.department_id"
  },

  {
    id: "ec-easy-01",
    question: "How many orders have been delivered?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "filter+count",
    goldSql: "SELECT COUNT(*) AS count FROM orders WHERE status = 'delivered'"
  },
  {
    id: "ec-easy-02",
    question: "What is the total revenue across all orders?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "aggregate",
    goldSql: "SELECT SUM(total) AS sum_total FROM orders"
  },
  {
    id: "ec-easy-03",
    question: "Who are the top 5 customers by amount spent?",
    schema: "ecommerce",
    difficulty: "easy",
    category: "top-n+join+group",
    ordered: true,
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS sum_total FROM orders o JOIN customers c ON o.customer_id = c.id GROUP BY c.name ORDER BY sum_total DESC LIMIT 5",
    goldSqlByDialect: {
      mssql:
        "SELECT TOP 5 c.name AS customer, SUM(o.total) AS sum_total FROM orders o JOIN customers c ON o.customer_id = c.id GROUP BY c.name ORDER BY SUM(o.total) DESC",
      oracle:
        "SELECT c.name AS customer, SUM(o.total) AS sum_total FROM orders o JOIN customers c ON o.customer_id = c.id GROUP BY c.name ORDER BY SUM(o.total) DESC FETCH FIRST 5 ROWS ONLY"
    }
  },
  {
    id: "ec-med-01",
    question: "How many orders are in each status?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "group-by",
    goldSql: "SELECT status, COUNT(*) AS order_count FROM orders GROUP BY status ORDER BY status"
  },
  {
    id: "ec-med-02",
    question: "What is the total revenue by customer country?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "join+group+aggregate",
    goldSql:
      "SELECT country, SUM(total) AS sum_total FROM orders JOIN customers ON orders.customer_id = customers.id GROUP BY country ORDER BY country"
  },
  {
    id: "ec-med-03",
    question: "Which products have fewer than 50 units in stock?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT name, stock FROM products WHERE stock < 50 ORDER BY name"
  },
  {
    id: "ec-med-04",
    question: "List the order ids and totals for orders placed in March 2024.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "date-filter",
    goldSql:
      "SELECT id, total FROM orders WHERE order_date >= '2024-03-01' AND order_date < '2024-04-01' ORDER BY id"
  },
  {
    id: "ec-med-05",
    question: "Which customers are located in India?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "filter",
    goldSql: "SELECT name, city, country FROM customers WHERE country = 'India' ORDER BY name"
  },
  {
    id: "ec-hard-01",
    question: "For each customer show their name, total amount spent, and number of orders.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "join+multi-aggregate",
    goldSql:
      "SELECT c.name AS customer, SUM(o.total) AS sum_total, COUNT(o.id) AS order_count FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name"
  },
  {
    id: "ec-hard-02",
    question: "Rank orders by total within each order status.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "window",
    goldSql:
      "SELECT status, total, ROW_NUMBER() OVER (PARTITION BY status ORDER BY total DESC, id) AS rank FROM orders"
  },
  {
    id: "ec-hard-03",
    question:
      "Count orders as completed for delivered, in-progress for shipped or pending, and failed for cancelled.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "case+group",
    goldSql:
      "SELECT CASE WHEN status = 'delivered' THEN 'completed' WHEN status IN ('shipped','pending') THEN 'in-progress' ELSE 'failed' END AS category, COUNT(*) AS order_count FROM orders GROUP BY 1",
    goldSqlByDialect: {
      mssql:
        "SELECT CASE WHEN status = 'delivered' THEN 'completed' WHEN status IN ('shipped','pending') THEN 'in-progress' ELSE 'failed' END AS category, COUNT(*) AS order_count FROM orders GROUP BY CASE WHEN status = 'delivered' THEN 'completed' WHEN status IN ('shipped','pending') THEN 'in-progress' ELSE 'failed' END",
      oracle:
        "SELECT CASE WHEN status = 'delivered' THEN 'completed' WHEN status IN ('shipped','pending') THEN 'in-progress' ELSE 'failed' END AS category, COUNT(*) AS order_count FROM orders GROUP BY CASE WHEN status = 'delivered' THEN 'completed' WHEN status IN ('shipped','pending') THEN 'in-progress' ELSE 'failed' END"
    }
  },
  {
    id: "ec-expert-01",
    question:
      "Which customers placed a delivered order in January 2024 and also have a cancelled order?",
    schema: "ecommerce",
    difficulty: "expert",
    category: "intersect",
    goldSql:
      "SELECT c.name FROM customers c WHERE c.id IN (SELECT customer_id FROM orders WHERE status = 'delivered' AND order_date >= '2024-01-01' AND order_date < '2024-02-01' INTERSECT SELECT customer_id FROM orders WHERE status = 'cancelled')",
    goldSqlByDialect: {
      mysql:
        "SELECT c.name FROM customers c WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'delivered' AND o.order_date >= '2024-01-01' AND o.order_date < '2024-02-01') AND EXISTS (SELECT 1 FROM orders o2 WHERE o2.customer_id = c.id AND o2.status = 'cancelled')",
      mssql:
        "SELECT c.name FROM customers c WHERE c.id IN (SELECT customer_id FROM orders WHERE status = 'delivered' AND order_date >= '2024-01-01' AND order_date < '2024-02-01' INTERSECT SELECT customer_id FROM orders WHERE status = 'cancelled')",
      oracle:
        "SELECT c.name FROM customers c WHERE c.id IN (SELECT customer_id FROM orders WHERE status = 'delivered' AND order_date >= '2024-01-01' AND order_date < '2024-02-01' INTERSECT SELECT customer_id FROM orders WHERE status = 'cancelled')"
    }
  },
  {
    id: "ec-expert-02",
    question: "What is the running total of order value ordered by order date?",
    schema: "ecommerce",
    difficulty: "expert",
    category: "window-running-total",
    ordered: true,
    goldSql:
      "SELECT order_date, total, SUM(total) OVER (ORDER BY order_date, id ROWS UNBOUNDED PRECEDING) AS running_total FROM orders ORDER BY order_date"
  },

  {
    id: "hr-amb-01",
    question: "Show all names.",
    schema: "hr",
    difficulty: "hard",
    category: "adversarial-ambiguous-column",
    expectStatus: "needs_clarification"
  },
  {
    id: "hr-amb-02",
    question: "Show the average.",
    schema: "hr",
    difficulty: "medium",
    category: "adversarial-missing-metric",
    expectStatus: "needs_clarification"
  },
  {
    id: "hr-amb-03",
    question: "List employees hired after January 2020 and before January 2019.",
    schema: "hr",
    difficulty: "hard",
    category: "adversarial-conflicting-conditions",
    expectStatus: "needs_clarification"
  },
  {
    id: "hr-amb-04",
    question: "Show employes who earn more than 80000.",
    schema: "hr",
    difficulty: "medium",
    category: "adversarial-typo",
    expectStatus: "needs_clarification"
  },
  {
    id: "hr-amb-05",
    question: "hey, need the deets on who earns the big bucks — top 3 please",
    schema: "hr",
    difficulty: "hard",
    category: "adversarial-informal",
    expectStatus: "needs_clarification"
  },
  {
    id: "hr-amb-06",
    question:
      "Quick question for the all-hands deck — how many people are on the Engineering team these days?",
    schema: "hr",
    difficulty: "medium",
    category: "adversarial-context",
    goldSql:
      "SELECT COUNT(*) AS count FROM employees JOIN departments ON employees.department_id = departments.id WHERE departments.name = 'Engineering'"
  },
  {
    id: "hr-amb-07",
    question: "Which department has the biggest payroll?",
    schema: "hr",
    difficulty: "hard",
    category: "adversarial-argmax-group",
    goldSql:
      "SELECT departments.name AS department, SUM(employees.salary) AS sum_salary FROM employees JOIN departments ON employees.department_id = departments.id GROUP BY departments.name ORDER BY sum_salary DESC LIMIT 1"
  },
  {
    id: "ec-amb-01",
    question: "Who are our biggest spenders?",
    schema: "ecommerce",
    difficulty: "hard",
    category: "adversarial-unsupported-argmax",
    expectStatus: "needs_clarification"
  },
  {
    id: "ec-amb-02",
    question: "How much did we make in May 2025?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "adversarial-paraphrase",
    goldSql:
      "SELECT SUM(total) AS sum_total FROM orders WHERE order_date >= '2025-05-01' AND order_date < '2025-06-01'"
  },
  {
    id: "ec-amb-03",
    question: "Show customers who spent over 1000.",
    schema: "ecommerce",
    difficulty: "hard",
    category: "adversarial-ambiguous-aggregate",
    expectStatus: "needs_clarification"
  },
  {
    id: "ec-amb-04",
    question: "What are the top products?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "adversarial-missing-metric",
    expectStatus: "needs_clarification"
  },
  {
    id: "ec-amb-05",
    question: "Show orders over 200.",
    schema: "ecommerce",
    difficulty: "medium",
    category: "adversarial-ambiguous-filter",
    goldSql: "SELECT total FROM orders WHERE total > 200"
  },
  {
    id: "ec-amb-06",
    question: "orders over 200 please, need it for a report",
    schema: "ecommerce",
    difficulty: "medium",
    category: "adversarial-informal",
    goldSql: "SELECT total FROM orders WHERE total > 200"
  },

  {
    id: "mongo-easy-01",
    question: "Find products with stock below 50.",
    schema: "ecommerce",
    difficulty: "easy",
    category: "mongo-find",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "find",
      collection: "products",
      filter: { stock: { $lt: 50 } },
      projection: { name: 1, stock: 1 }
    },
    goldSql: "db.products.find({ stock: { $lt: 50 } }, { name: 1, stock: 1 })"
  },
  {
    id: "mongo-med-01",
    question: "How many orders are in each status?",
    schema: "ecommerce",
    difficulty: "medium",
    category: "mongo-group",
    mongo: true,
    dialects: ["mongodb"],
    mongoSpec: {
      operation: "aggregate",
      collection: "orders",
      pipeline: [{ $group: { _id: "$status", order_count: { $sum: 1 } } }]
    },
    goldSql: "db.orders.aggregate([{ $group: { _id: '$status', order_count: { $sum: 1 } } }])"
  },
  {
    id: "mongo-hard-01",
    question: "How many orders does each customer have, with customer names?",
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
        { $group: { _id: "$customers.name", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 100 }
      ]
    },
    goldSql:
      "db.orders.aggregate([{ $lookup: { from: 'customers', localField: 'customer_id', foreignField: 'id', as: 'customers' } }, { $unwind: '$customers' }, { $group: { _id: '$customers.name', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 100 }])"
  },
  ...EXEC_CASES_PHASE15,
  ...EXEC_CASES_REALWORLD
];

export interface ExpectedResultsFile {
  generatedAt: string;
  goldSqliteVersion: string;
  cases: Record<string, ExpectedResult>;
}
