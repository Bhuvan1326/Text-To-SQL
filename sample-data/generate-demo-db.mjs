#!/usr/bin/env node
/**
 * Generates sample-data/demo.sqlite — a deterministic, fictional dataset
 * used for demos, manual testing, and integration tests. Contains no real
 * personal data. Re-run this script any time to rebuild the file from
 * scratch:
 *
 *   node sample-data/generate-demo-db.mjs
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.join(__dirname, "demo.sqlite");

if (existsSync(outPath)) {
  rmSync(outPath);
}
mkdirSync(__dirname, { recursive: true });

const db = new DatabaseSync(outPath);

db.exec(`
  CREATE TABLE departments (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL
  );

  CREATE TABLE employees (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    department_id INTEGER REFERENCES departments(id),
    salary NUMERIC NOT NULL,
    hire_date TEXT NOT NULL,
    city TEXT NOT NULL
  );

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    customer_name TEXT NOT NULL,
    amount NUMERIC NOT NULL,
    order_date TEXT NOT NULL,
    status TEXT NOT NULL
  );

  CREATE INDEX idx_employees_department ON employees(department_id);
`);

const departments = [
  [1, "Engineering"],
  [2, "Sales"],
  [3, "Human Resources"]
];

const insertDept = db.prepare("INSERT INTO departments (id, name) VALUES (?, ?)");
for (const row of departments) insertDept.run(...row);

// Fictional employees only — no real personal data.
const employees = [
  [1, "Asha Patil", 1, 185000, "2020-01-15", "Pune"],
  [2, "Ravi Shah", 2, 120000, "2019-03-01", "Mumbai"],
  [3, "Meera Joshi", 1, 210000, "2018-07-22", "Pune"],
  [4, "Karan Mehta", 3, 95000, "2021-11-05", "Bengaluru"],
  [5, "Divya Nair", 1, 175000, "2022-02-14", "Bengaluru"],
  [6, "Sanjay Kulkarni", 2, 132000, "2017-09-30", "Pune"],
  [7, "Priya Desai", 3, 88000, "2023-04-18", "Mumbai"],
  [8, "Arjun Reddy", 1, 198000, "2016-12-01", "Hyderabad"]
];

const insertEmp = db.prepare(
  "INSERT INTO employees (id, name, department_id, salary, hire_date, city) VALUES (?, ?, ?, ?, ?, ?)"
);
for (const row of employees) insertEmp.run(...row);

const orders = [
  [1, "Bright Retail Co", 62000, "2024-01-10", "completed"],
  [2, "Northwind Traders", 15000, "2024-02-03", "completed"],
  [3, "Bright Retail Co", 48000, "2024-03-12", "pending"],
  [4, "Skyline Foods", 71500, "2024-04-01", "completed"],
  [5, "Northwind Traders", 22000, "2024-05-19", "cancelled"],
  [6, "Harbor Logistics", 95000, "2024-06-07", "completed"],
  [7, "Skyline Foods", 33000, "2024-07-22", "completed"],
  [8, "Bright Retail Co", 54000, "2024-08-15", "pending"],
  [9, "Harbor Logistics", 61000, "2024-09-02", "completed"],
  [10, "Northwind Traders", 40500, "2024-10-11", "completed"],
  [11, "Skyline Foods", 27000, "2024-11-20", "completed"],
  [12, "Harbor Logistics", 83000, "2024-12-05", "completed"]
];

const insertOrder = db.prepare(
  "INSERT INTO orders (id, customer_name, amount, order_date, status) VALUES (?, ?, ?, ?, ?)"
);
for (const row of orders) insertOrder.run(...row);

db.close();

console.log(`Generated ${outPath}`);
