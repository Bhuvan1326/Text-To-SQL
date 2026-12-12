import type { SchemaTable } from "@text-to-sql/shared";

const col = (
  name: string,
  type: string,
  opts: { pk?: boolean; sensitive?: boolean; nullable?: boolean } = {}
) => ({
  name,
  type,
  nullable: opts.nullable ?? !opts.pk,
  primaryKey: opts.pk ?? false,
  sensitive: opts.sensitive ?? false
});

const fk = (column: string, referencesTable: string, referencesColumn = "id") => ({
  column,
  referencesTable,
  referencesColumn
});

export const hrSchema: SchemaTable[] = [
  {
    name: "departments",
    columns: [col("id", "INTEGER", { pk: true }), col("name", "TEXT")],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 6,
    isView: false
  },
  {
    name: "employees",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("department_id", "INTEGER"),
      col("salary", "NUMERIC", { sensitive: true }),
      col("age", "INTEGER"),
      col("hire_date", "DATE"),
      col("city", "TEXT"),
      col("email", "TEXT", { sensitive: true }),
      col("manager_id", "INTEGER")
    ],
    foreignKeys: [fk("department_id", "departments"), fk("manager_id", "employees")],
    indexes: [],
    approxRowCount: 50,
    isView: false
  },
  {
    name: "projects",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("budget", "NUMERIC"),
      col("department_id", "INTEGER")
    ],
    foreignKeys: [fk("department_id", "departments")],
    indexes: [],
    approxRowCount: 12,
    isView: false
  },
  {
    name: "employee_projects",
    columns: [col("employee_id", "INTEGER"), col("project_id", "INTEGER"), col("role", "TEXT")],
    foreignKeys: [fk("employee_id", "employees"), fk("project_id", "projects")],
    indexes: [],
    approxRowCount: 80,
    isView: false
  }
];

export const ecommerceSchema: SchemaTable[] = [
  {
    name: "customers",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("email", "TEXT", { sensitive: true }),
      col("city", "TEXT"),
      col("country", "TEXT"),
      col("signup_date", "DATE")
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 200,
    isView: false
  },
  {
    name: "products",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("category", "TEXT"),
      col("price", "NUMERIC"),
      col("stock", "INTEGER")
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 60,
    isView: false
  },
  {
    name: "orders",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("customer_id", "INTEGER"),
      col("order_date", "DATE"),
      col("status", "TEXT"),
      col("total", "NUMERIC")
    ],
    foreignKeys: [fk("customer_id", "customers")],
    indexes: [],
    approxRowCount: 500,
    isView: false
  },
  {
    name: "order_items",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("order_id", "INTEGER"),
      col("product_id", "INTEGER"),
      col("quantity", "INTEGER"),
      col("unit_price", "NUMERIC")
    ],
    foreignKeys: [fk("order_id", "orders"), fk("product_id", "products")],
    indexes: [],
    approxRowCount: 2000,
    isView: false
  },
  {
    name: "payments",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("order_id", "INTEGER"),
      col("amount", "NUMERIC"),
      col("method", "TEXT"),
      col("status", "TEXT"),
      col("paid_date", "DATE")
    ],
    foreignKeys: [fk("order_id", "orders")],
    indexes: [],
    approxRowCount: 800,
    isView: false
  },
  {
    name: "promotions",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("discount_pct", "NUMERIC"),
      col("start_date", "DATE"),
      col("end_date", "DATE")
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 0,
    isView: false
  }
];

export const universitySchema: SchemaTable[] = [
  {
    name: "students",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("email", "TEXT", { sensitive: true }),
      col("city", "TEXT"),
      col("country", "TEXT"),
      col("enrollment_date", "DATE"),
      col("gpa", "NUMERIC")
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 500,
    isView: false
  },
  {
    name: "courses",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("department", "TEXT"),
      col("credits", "INTEGER")
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 120,
    isView: false
  },
  {
    name: "enrollments",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("student_id", "INTEGER"),
      col("course_id", "INTEGER"),
      col("semester", "TEXT"),
      col("grade", "TEXT"),
      col("enrolled_date", "DATE")
    ],
    foreignKeys: [fk("student_id", "students"), fk("course_id", "courses")],
    indexes: [],
    approxRowCount: 3000,
    isView: false
  },
  {
    name: "scholarships",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("student_id", "INTEGER"),
      col("amount", "NUMERIC"),
      col("award_date", "DATE")
    ],
    foreignKeys: [fk("student_id", "students")],
    indexes: [],
    approxRowCount: 0,
    isView: false
  }
];

export const financeSchema: SchemaTable[] = [
  {
    name: "accounts",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("name", "TEXT"),
      col("type", "TEXT"),
      col("balance", "NUMERIC", { sensitive: true }),
      col("opened_date", "DATE")
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 2000,
    isView: false
  },
  {
    name: "transactions",
    columns: [
      col("id", "INTEGER", { pk: true }),
      col("account_id", "INTEGER"),
      col("amount", "NUMERIC"),
      col("type", "TEXT"),
      col("description", "TEXT"),
      col("transacted_at", "DATE")
    ],
    foreignKeys: [fk("account_id", "accounts")],
    indexes: [],
    approxRowCount: 20000,
    isView: false
  }
];

export const EVAL_SCHEMAS: Record<string, SchemaTable[]> = {
  hr: hrSchema,
  ecommerce: ecommerceSchema,
  university: universitySchema,
  finance: financeSchema
};
