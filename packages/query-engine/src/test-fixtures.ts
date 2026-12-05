import type { SchemaTable } from "@querypilot/shared";

/** Mirrors sample-data's departments/employees/orders schema, used across query-engine tests. */
export const sampleSchema: SchemaTable[] = [
  {
    name: "departments",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      { name: "name", type: "TEXT", nullable: false, primaryKey: false, sensitive: false }
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 3,
    isView: false
  },
  {
    name: "employees",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      { name: "name", type: "TEXT", nullable: false, primaryKey: false, sensitive: false },
      {
        name: "department_id",
        type: "INTEGER",
        nullable: true,
        primaryKey: false,
        sensitive: false
      },
      { name: "salary", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: true },
      { name: "hire_date", type: "DATE", nullable: true, primaryKey: false, sensitive: false },
      { name: "city", type: "TEXT", nullable: true, primaryKey: false, sensitive: false },
      { name: "email", type: "TEXT", nullable: true, primaryKey: false, sensitive: true }
    ],
    foreignKeys: [
      { column: "department_id", referencesTable: "departments", referencesColumn: "id" }
    ],
    indexes: [],
    approxRowCount: 8,
    isView: false
  },
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      { name: "customer_name", type: "TEXT", nullable: false, primaryKey: false, sensitive: false },
      { name: "amount", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: false },
      { name: "order_date", type: "DATE", nullable: true, primaryKey: false, sensitive: false },
      { name: "status", type: "TEXT", nullable: true, primaryKey: false, sensitive: false }
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: 12,
    isView: false
  }
];
