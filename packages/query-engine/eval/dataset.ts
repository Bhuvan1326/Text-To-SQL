import type { DialectId } from "@text-to-sql/shared";

export type EvalDifficulty = "easy" | "medium" | "hard" | "expert";
export type EvalMode = "schema" | "schema_free";

export interface EvalExpectations {
  status?: "success" | "needs_clarification";
  queryContains?: RegExp[];
  queryNotContains?: RegExp[];
  joinCount?: number;
  groupByCols?: string[];
  having?: boolean;
  orderBy?: Array<{ expr: string; dir?: "ASC" | "DESC" }>;
  limit?: number;
  offset?: number;
  distinct?: boolean;
  windowFn?: string;
  setOp?: "UNION" | "INTERSECT" | "EXCEPT";
  subquery?: "exists" | "scalar" | "in";
  caseExpr?: boolean;
  aggregateFn?: string;
  mongoStages?: string[];
  complexity?: EvalDifficulty;
  tablesUsed?: string[];
  columnsUsed?: string[];
  semanticValidationPassed?: boolean;
  executionEligible?: boolean;
  inferredIdentifiersMarked?: boolean;
}

export interface EvalCase {
  id: string;
  difficulty: EvalDifficulty;
  mode: EvalMode;
  question: string;
  schema?: string;
  dialect?: DialectId;
  mongo?: boolean;
  expect: EvalExpectations;
}

const H = "hr";
const E = "ecommerce";

export const EVAL_DATASET: EvalCase[] = [
  {
    id: "easy-01",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "Show all employees.",
    expect: { queryContains: [/SELECT/i, /FROM\s+employees/i], complexity: "easy" }
  },
  {
    id: "easy-02",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "How many employees are there?",
    expect: { queryContains: [/COUNT\s*\(\s*\*\s*\)/i], aggregateFn: "COUNT" }
  },
  {
    id: "easy-03",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "List employees in Pune.",
    expect: { queryContains: [/city\s*=\s*'Pune'/i] }
  },
  {
    id: "easy-04",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "Show employees older than 30.",
    expect: { queryContains: [/age\s*>\s*30/i] }
  },
  {
    id: "easy-05",
    difficulty: "easy",
    mode: "schema",
    schema: E,
    question: "Show orders with status shipped.",
    expect: { queryContains: [/status/i, /shipped/i] }
  },
  {
    id: "easy-06",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "Show the top 5 employees by salary.",
    expect: {
      queryContains: [
        /ORDER\s+BY\s*(?:\([\s\S]*?\)\s*(?:ASC|DESC)\s*,\s*)*\bsalary\s+DESC\b/i,
        /LIMIT\s+5/i
      ],
      limit: 5,
      orderBy: [{ expr: "salary", dir: "DESC" }]
    }
  },
  {
    id: "easy-07",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "Show distinct cities of employees.",
    expect: { queryContains: [/DISTINCT/i, /city/i], distinct: true }
  },
  {
    id: "easy-08",
    difficulty: "easy",
    mode: "schema",
    schema: E,
    question: "Show products priced between 100 and 500.",
    expect: { queryContains: [/price/i, /BETWEEN|>=.*AND.*<=/i] }
  },
  {
    id: "easy-09",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "Show employees whose name is like 'A%'.",
    expect: { queryContains: [/name/i, /LIKE/i] }
  },
  {
    id: "easy-10",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "Show employees in Mumbai or Delhi.",
    expect: { queryContains: [/city/i, /Mumbai/i, /Delhi/i, /IN|OR/i] }
  },
  {
    id: "easy-11",
    difficulty: "easy",
    mode: "schema",
    schema: E,
    question: "Show orders that are not cancelled.",
    expect: { queryContains: [/status/i, /cancelled/i, /NOT|!=|<>/i] }
  },
  {
    id: "easy-12",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    question: "What is the average salary?",
    expect: { queryContains: [/AVG\s*\(\s*salary\s*\)/i], aggregateFn: "AVG" }
  },

  {
    id: "med-01",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show average salary by department.",
    expect: {
      queryContains: [/GROUP\s+BY/i, /AVG\s*\(\s*(?:[\w"`]+\.)?salary\s*\)/i],
      groupByCols: ["departments.name"],
      aggregateFn: "AVG",
      complexity: "hard"
    }
  },
  {
    id: "med-02",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show total salary by city.",
    expect: {
      queryContains: [/GROUP\s+BY/i, /SUM\s*\(\s*salary\s*\)/i, /city/i],
      groupByCols: ["city"],
      aggregateFn: "SUM"
    }
  },
  {
    id: "med-03",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show employees with their departments.",
    expect: {
      queryContains: [
        /JOIN\s+["'`]?departments["'`]?/i,
        /["'`]?department_id["'`]?\s*=\s*["'`]?departments["'`]?\s*\.\s*["'`]?id["'`]?/i
      ],
      joinCount: 1,
      tablesUsed: ["employees", "departments"],
      complexity: "medium"
    }
  },
  {
    id: "med-04",
    difficulty: "medium",
    mode: "schema",
    schema: E,
    question: "Show orders along with their customers.",
    expect: {
      queryContains: [/JOIN\s+["'`]?customers["'`]?/i],
      joinCount: 1,
      tablesUsed: ["orders", "customers"]
    }
  },
  {
    id: "med-05",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show departments with more than 2 employees.",
    expect: {
      queryContains: [/GROUP\s+BY/i, /HAVING/i, /COUNT/i],
      having: true,
      groupByCols: ["departments.name"]
    }
  },
  {
    id: "med-06",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show the top 5 highest paid employees.",
    expect: {
      queryContains: [
        /ORDER\s+BY\s*(?:\([\s\S]*?\)\s*(?:ASC|DESC)\s*,\s*)*\bsalary\s+DESC\b/i,
        /LIMIT\s+5/i
      ],
      limit: 5
    }
  },
  {
    id: "med-07",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show employees hired in 2020.",
    expect: {
      queryContains: [/hire_date/i, /2020-01-01/i, /2020-12-31/i]
    }
  },
  {
    id: "med-08",
    difficulty: "medium",
    mode: "schema",
    schema: E,
    question: "Show total order amount by status.",
    expect: {
      queryContains: [/GROUP\s+BY/i, /status/i],
      groupByCols: ["status"]
    }
  },
  {
    id: "med-09",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show employees with salary above 50000.",
    expect: { queryContains: [/salary\s*>\s*50000/i] }
  },
  {
    id: "med-10",
    difficulty: "medium",
    mode: "schema",
    schema: E,
    question: "Show customers from Mumbai.",
    expect: { queryContains: [/city\s*=\s*'Mumbai'/i] }
  },
  {
    id: "med-11",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show the bottom 3 employees by age.",
    expect: {
      queryContains: [
        /ORDER\s+BY\s*(?:\([\s\S]*?\)\s*(?:ASC|DESC)\s*,\s*)*\bage\s+ASC\b/i,
        /LIMIT\s+3/i
      ],
      orderBy: [{ expr: "age", dir: "ASC" }],
      limit: 3
    }
  },
  {
    id: "med-12",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show the 10 oldest employees.",
    expect: {
      queryContains: [/hire_date/i, /ORDER\s+BY/i, /ASC|DESC/i],
      limit: 10
    }
  },
  {
    id: "med-13",
    difficulty: "medium",
    mode: "schema",
    schema: E,
    question: "Count orders per customer.",
    expect: {
      queryContains: [/COUNT/i, /GROUP\s+BY/i],
      groupByCols: ["customers.name"]
    }
  },
  {
    id: "med-14",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    question: "Show employees page 2.",
    expect: { queryContains: [/LIMIT\s+10/i, /OFFSET\s+10/i], offset: 10 }
  },

  {
    id: "hard-01",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    question: "Show employees with row number per department ordered by salary.",
    expect: {
      queryContains: [/ROW_NUMBER\s*\(\s*\)\s*OVER/i, /PARTITION\s+BY/i],
      windowFn: "ROW_NUMBER",
      complexity: "hard"
    }
  },
  {
    id: "hard-02",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    question: "Show the running total of salary by hire date.",
    expect: {
      queryContains: [
        /SUM\s*\(\s*salary\s*\)\s*OVER/i,
        /ORDER\s+BY\s*(?:\([\s\S]*?\)\s*(?:ASC|DESC)\s*,\s*)*\bhire_date\b/i
      ],
      windowFn: "SUM",
      complexity: "hard"
    }
  },
  {
    id: "hard-03",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    question: "Show employees who have projects.",
    expect: {
      queryContains: [/EXISTS/i],
      subquery: "exists",
      complexity: "medium"
    }
  },
  {
    id: "hard-04",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show orders whose total is above the average order total.",
    expect: {
      queryContains: [/SELECT/i, /AVG/i, /total/i],
      subquery: "scalar"
    }
  },
  {
    id: "hard-05",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    question: "Rank employees by salary within each department.",
    expect: {
      queryContains: [/ROW_NUMBER|RANK|DENSE_RANK/i, /OVER/i, /PARTITION\s+BY/i],
      windowFn: "ROW_NUMBER"
    }
  },
  {
    id: "hard-06",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show the previous order total for each order.",
    expect: {
      queryContains: [/LAG|LEAD/i, /OVER/i],
      windowFn: "LAG"
    }
  },
  {
    id: "hard-07",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show orders in January 2024 UNION orders in February 2024.",
    expect: {
      status: "success",
      setOp: "UNION"
    }
  },
  {
    id: "hard-08",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show shipped orders UNION delivered orders.",
    expect: {
      queryContains: [/UNION/i],
      setOp: "UNION",
      complexity: "hard"
    }
  },
  {
    id: "hard-09",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show total revenue by customer city.",
    expect: {
      queryContains: [/JOIN\s+["'`]?customers["'`]?/i, /GROUP\s+BY/i, /city/i],
      joinCount: 1,
      groupByCols: ["city"],
      complexity: "hard"
    }
  },
  {
    id: "hard-10",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show top 5 products by total quantity sold.",
    expect: {
      queryContains: [/JOIN/i, /GROUP\s+BY/i, /quantity/i],
      joinCount: 1,
      groupByCols: ["products.name"]
    }
  },
  {
    id: "hard-11",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    question: "Show employees with more than 5 years of experience.",
    expect: { status: "success" }
  },
  {
    id: "hard-12",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show monthly order totals for 2024.",
    expect: { status: "success" }
  },
  {
    id: "hard-13",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    question: "Show department names with employee count above 3.",
    expect: {
      queryContains: [/HAVING/i, /COUNT/i],
      having: true
    }
  },
  {
    id: "hard-14",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    question: "Show customers who placed orders over 1000.",
    expect: {
      queryContains: [/EXISTS|JOIN|IN\s*\(/i],
      subquery: "exists"
    }
  },

  {
    id: "exp-01",
    difficulty: "expert",
    mode: "schema",
    schema: H,
    question: "Categorize employees into salary bands and count them per band.",
    expect: {
      queryContains: [/CASE/i, /END/i, /GROUP\s+BY/i],
      caseExpr: true,
      complexity: "hard"
    }
  },
  {
    id: "exp-02",
    difficulty: "expert",
    mode: "schema",
    schema: E,
    question: "Show orders UNION refunded orders INTERSECT high value orders.",
    expect: { status: "needs_clarification" }
  },
  {
    id: "exp-03",
    difficulty: "expert",
    mode: "schema",
    schema: E,
    question: "Show the moving average of order totals.",
    expect: {
      queryContains: [/AVG\s*\(.*\)\s*OVER/i],
      windowFn: "AVG",
      complexity: "hard"
    }
  },
  {
    id: "exp-04",
    difficulty: "expert",
    mode: "schema",
    schema: H,
    question: "Show employees with dense rank of salary per city.",
    expect: {
      queryContains: [/DENSE_RANK/i, /OVER/i],
      windowFn: "DENSE_RANK"
    }
  },
  {
    id: "exp-05",
    difficulty: "expert",
    mode: "schema",
    schema: E,
    question: "Show cumulative revenue per customer over time.",
    expect: {
      queryContains: [/SUM/i, /OVER/i],
      windowFn: "SUM"
    }
  },
  {
    id: "exp-06",
    difficulty: "expert",
    mode: "schema",
    schema: E,
    question: "Find products that appear in orders from both Mumbai and Delhi customers.",
    expect: { status: "success" }
  },
  {
    id: "exp-07",
    difficulty: "expert",
    mode: "schema",
    schema: H,
    question: "Show the second highest salary per department.",
    expect: {
      queryContains: [/ROW_NUMBER|RANK|DENSE_RANK/i, /OVER/i],
      windowFn: "ROW_NUMBER"
    }
  },
  {
    id: "exp-08",
    difficulty: "expert",
    mode: "schema",
    schema: E,
    question: "Compute 7-day moving average of daily order totals.",
    expect: { status: "success" }
  },

  {
    id: "dialect-pg-join",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    dialect: "postgresql",
    question: "Show employees with their departments.",
    expect: {
      queryContains: [/JOIN\s+["'`]?departments["'`]?/i, /"employees"|employees/i],
      joinCount: 1
    }
  },
  {
    id: "dialect-mysql-join",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    dialect: "mysql",
    question: "Show employees with their departments.",
    expect: {
      queryContains: [/JOIN\s+["'`]?departments["'`]?/i, /LIMIT/i],
      joinCount: 1
    }
  },
  {
    id: "dialect-oracle-join",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    dialect: "oracle",
    question: "Show employees with their departments.",
    expect: {
      queryContains: [/JOIN\s+["'`]?departments["'`]?/i, /FETCH\s+(NEXT|FIRST)\s+\d+\s+ROWS/i],
      queryNotContains: [/\bLIMIT\b/i],
      joinCount: 1
    }
  },
  {
    id: "dialect-mssql-join",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    dialect: "mssql",
    question: "Show employees with their departments.",
    expect: {
      queryContains: [/JOIN\s+["'`]?departments["'`]?/i, /TOP\s+\d+|OFFSET\s+\d+\s+ROWS/i],
      queryNotContains: [/\bLIMIT\b/i],
      joinCount: 1
    }
  },
  {
    id: "dialect-sqlite-join",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    dialect: "sqlite",
    question: "Show employees with their departments.",
    expect: {
      queryContains: [/JOIN\s+["'`]?departments["'`]?/i, /LIMIT/i],
      joinCount: 1
    }
  },
  {
    id: "dialect-mysql-window",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    dialect: "mysql",
    question: "Rank employees by salary per department.",
    expect: {
      queryContains: [/RANK|ROW_NUMBER/i, /OVER/i]
    }
  },
  {
    id: "dialect-oracle-window",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    dialect: "oracle",
    question: "Rank employees by salary per department.",
    expect: {
      queryContains: [/RANK|ROW_NUMBER/i, /OVER/i],
      queryNotContains: [/\bLIMIT\b/i]
    }
  },
  {
    id: "dialect-mssql-page",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    dialect: "mssql",
    question: "Show employees page 2 by salary.",
    expect: {
      queryContains: [/OFFSET\s+10\s+ROWS/i, /FETCH\s+NEXT\s+10\s+ROWS/i, /salary/i],
      offset: 10,
      limit: 10
    }
  },
  {
    id: "dialect-pg-page",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    dialect: "postgresql",
    question: "Show employees page 2.",
    expect: { queryContains: [/LIMIT\s+10/i, /OFFSET\s+10/i] }
  },

  {
    id: "sf-easy-01",
    difficulty: "easy",
    mode: "schema_free",
    question: "Show all employees.",
    expect: {
      queryContains: [/SELECT/i, /employees/i],
      executionEligible: false,
      inferredIdentifiersMarked: true
    }
  },
  {
    id: "sf-easy-02",
    difficulty: "easy",
    mode: "schema_free",
    question: "How many customers are there?",
    expect: {
      queryContains: [/COUNT/i],
      executionEligible: false
    }
  },
  {
    id: "sf-easy-03",
    difficulty: "easy",
    mode: "schema_free",
    question: "Show orders from last month.",
    expect: {
      status: "success",
      executionEligible: false
    }
  },
  {
    id: "sf-med-01",
    difficulty: "medium",
    mode: "schema_free",
    question: "Show average salary by department.",
    expect: {
      queryContains: [/GROUP\s+BY/i, /AVG/i],
      executionEligible: false
    }
  },
  {
    id: "sf-med-02",
    difficulty: "medium",
    mode: "schema_free",
    question: "Show employees with their departments.",
    expect: {
      queryContains: [/JOIN/i],
      joinCount: 1,
      executionEligible: false
    }
  },
  {
    id: "sf-hard-01",
    difficulty: "hard",
    mode: "schema_free",
    question: "Show employees with row number per department ordered by salary.",
    expect: {
      queryContains: [/ROW_NUMBER/i, /OVER/i],
      windowFn: "ROW_NUMBER",
      executionEligible: false
    }
  },
  {
    id: "sf-hard-02",
    difficulty: "hard",
    mode: "schema_free",
    question: "Show the running total of salary.",
    expect: {
      queryContains: [/SUM\s*\(.*\)\s*OVER/i],
      windowFn: "SUM",
      executionEligible: false
    }
  },
  {
    id: "sf-hard-03",
    difficulty: "hard",
    mode: "schema_free",
    dialect: "mongodb",
    mongo: true,
    question: "Find employees in Pune.",
    expect: {
      mongoStages: ["$match"],
      executionEligible: false
    }
  },

  {
    id: "mongo-01",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    mongo: true,
    question: "Find employees in Pune.",
    expect: {
      mongoStages: ["$match"],
      executionEligible: true
    }
  },
  {
    id: "mongo-02",
    difficulty: "easy",
    mode: "schema",
    schema: H,
    mongo: true,
    question: "Count employees.",
    expect: {
      mongoStages: ["$count"]
    }
  },
  {
    id: "mongo-03",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    mongo: true,
    question: "Show average salary by department.",
    expect: {
      mongoStages: ["$group", "$sort"],
      complexity: "hard"
    }
  },
  {
    id: "mongo-04",
    difficulty: "medium",
    mode: "schema",
    schema: E,
    mongo: true,
    question: "Show orders with total over 500.",
    expect: {
      mongoStages: ["$match"]
    }
  },
  {
    id: "mongo-05",
    difficulty: "medium",
    mode: "schema",
    schema: H,
    mongo: true,
    question: "Show the top 5 employees by salary.",
    expect: {
      mongoStages: ["$sort"],
      limit: 5
    }
  },
  {
    id: "mongo-06",
    difficulty: "hard",
    mode: "schema",
    schema: H,
    mongo: true,
    question: "Show departments with more than 2 employees.",
    expect: {
      mongoStages: ["$group", "$match"],
      having: true
    }
  },
  {
    id: "mongo-07",
    difficulty: "hard",
    mode: "schema",
    schema: E,
    mongo: true,
    question: "Show orders along with their customers.",
    expect: {
      mongoStages: ["$lookup"]
    }
  }
];
