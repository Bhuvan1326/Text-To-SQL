export interface SeedTable {
  name: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export interface SeedSchema {
  tables: SeedTable[];
}

const hrDepartments: SeedTable = {
  name: "departments",
  columns: ["id", "name"],
  rows: [
    { id: 1, name: "Engineering" },
    { id: 2, name: "Sales" },
    { id: 3, name: "Marketing" },
    { id: 4, name: "HR" },
    { id: 5, name: "Finance" }
  ]
};

const hrEmployees: SeedTable = {
  name: "employees",
  columns: [
    "id",
    "name",
    "department_id",
    "salary",
    "age",
    "hire_date",
    "city",
    "email",
    "manager_id"
  ],
  rows: [
    {
      id: 1,
      name: "Alice Kumar",
      department_id: 1,
      salary: 95000,
      age: 34,
      hire_date: "2021-03-15",
      city: "Pune",
      email: "alice.kumar@example.com",
      manager_id: 7
    },
    {
      id: 2,
      name: "Bob Singh",
      department_id: 1,
      salary: 88000,
      age: 29,
      hire_date: "2022-06-01",
      city: "Mumbai",
      email: "bob.singh@example.com",
      manager_id: 7
    },
    {
      id: 3,
      name: "Carol D'Souza",
      department_id: 1,
      salary: 102000,
      age: 41,
      hire_date: "2020-11-20",
      city: "Bangalore",
      email: "carol.dsouza@example.com",
      manager_id: 7
    },
    {
      id: 4,
      name: "David Mehta",
      department_id: 1,
      salary: 76000,
      age: 26,
      hire_date: "2023-01-10",
      city: "Delhi",
      email: "david.mehta@example.com",
      manager_id: 7
    },
    {
      id: 5,
      name: "Emma Rao",
      department_id: 1,
      salary: 91000,
      age: 38,
      hire_date: "2021-08-05",
      city: "Hyderabad",
      email: "emma.rao@example.com",
      manager_id: 7
    },
    {
      id: 6,
      name: "Frank Liu",
      department_id: 1,
      salary: 84000,
      age: 31,
      hire_date: "2022-02-14",
      city: "Pune",
      email: "frank.liu@example.com",
      manager_id: 7
    },
    {
      id: 7,
      name: "Grace Patel",
      department_id: 1,
      salary: 99000,
      age: 45,
      hire_date: "2019-05-30",
      city: "Mumbai",
      email: "grace.patel@example.com",
      manager_id: null
    },
    {
      id: 8,
      name: "Henry Wu",
      department_id: 1,
      salary: 72000,
      age: 27,
      hire_date: "2023-09-18",
      city: "Chennai",
      email: "henry.wu@example.com",
      manager_id: 7
    },
    {
      id: 9,
      name: "Ivy Chen",
      department_id: 2,
      salary: 68000,
      age: 30,
      hire_date: "2022-04-22",
      city: "Delhi",
      email: "ivy.chen@example.com",
      manager_id: 14
    },
    {
      id: 10,
      name: "Jack Brown",
      department_id: 2,
      salary: 74000,
      age: 33,
      hire_date: "2021-10-08",
      city: "Pune",
      email: "jack.brown@example.com",
      manager_id: 14
    },
    {
      id: 11,
      name: "Kate Smith",
      department_id: 2,
      salary: 71000,
      age: 28,
      hire_date: "2023-03-25",
      city: "Bangalore",
      email: "kate.smith@example.com",
      manager_id: 14
    },
    {
      id: 12,
      name: "Liam O'Neil",
      department_id: 2,
      salary: 79000,
      age: 36,
      hire_date: "2020-07-12",
      city: "Hyderabad",
      email: "liam.oneil@example.com",
      manager_id: 14
    },
    {
      id: 13,
      name: "Mia Garcia",
      department_id: 2,
      salary: 66000,
      age: 24,
      hire_date: "2024-01-15",
      city: "Mumbai",
      email: "mia.garcia@example.com",
      manager_id: 14
    },
    {
      id: 14,
      name: "Noah Kim",
      department_id: 2,
      salary: 73000,
      age: 39,
      hire_date: "2019-12-01",
      city: "Delhi",
      email: "noah.kim@example.com",
      manager_id: null
    },
    {
      id: 15,
      name: "Olivia Brown",
      department_id: 3,
      salary: 62000,
      age: 32,
      hire_date: "2022-08-19",
      city: "Pune",
      email: "olivia.brown@example.com",
      manager_id: 17
    },
    {
      id: 16,
      name: "Paul Singh",
      department_id: 3,
      salary: 58000,
      age: 25,
      hire_date: "2023-06-30",
      city: "Bangalore",
      email: "paul.singh@example.com",
      manager_id: 17
    },
    {
      id: 17,
      name: "Quinn Adams",
      department_id: 3,
      salary: 64000,
      age: 35,
      hire_date: "2021-04-11",
      city: "Chennai",
      email: "quinn.adams@example.com",
      manager_id: null
    },
    {
      id: 18,
      name: "Rachel Gupta",
      department_id: 3,
      salary: 69000,
      age: 29,
      hire_date: "2022-11-05",
      city: "Hyderabad",
      email: "rachel.gupta@example.com",
      manager_id: 17
    },
    {
      id: 19,
      name: "Sam Taylor",
      department_id: 4,
      salary: 55000,
      age: 42,
      hire_date: "2018-09-17",
      city: "Mumbai",
      email: "sam.taylor@example.com",
      manager_id: 20
    },
    {
      id: 20,
      name: "Tara Joshi",
      department_id: 4,
      salary: 60000,
      age: 37,
      hire_date: "2020-02-28",
      city: "Delhi",
      email: "tara.joshi@example.com",
      manager_id: null
    },
    {
      id: 21,
      name: "Uma Verma",
      department_id: 4,
      salary: 57000,
      age: 31,
      hire_date: "2023-10-02",
      city: "Pune",
      email: "uma.verma@example.com",
      manager_id: 20
    },
    {
      id: 22,
      name: "Victor Hansen",
      department_id: 5,
      salary: 81000,
      age: 44,
      hire_date: "2017-06-19",
      city: "Bangalore",
      email: "victor.hansen@example.com",
      manager_id: null
    },
    {
      id: 23,
      name: "Wendy Clark",
      department_id: 5,
      salary: 85000,
      age: 40,
      hire_date: "2019-03-08",
      city: "Hyderabad",
      email: "wendy.clark@example.com",
      manager_id: 22
    },
    {
      id: 24,
      name: "Xavier Roy",
      department_id: 5,
      salary: 78000,
      age: 35,
      hire_date: "2021-12-12",
      city: "Chennai",
      email: "xavier.roy@example.com",
      manager_id: 22
    }
  ]
};

const hrProjects: SeedTable = {
  name: "projects",
  columns: ["id", "name", "budget", "department_id"],
  rows: [
    { id: 1, name: "Atlas Migration", budget: 250000, department_id: 1 },
    { id: 2, name: "CRM Redesign", budget: 180000, department_id: 1 },
    { id: 3, name: "Sales Q4 Campaign", budget: 95000, department_id: 2 },
    { id: 4, name: "Partner Portal", budget: 140000, department_id: 2 },
    { id: 5, name: "Brand Refresh", budget: 60000, department_id: 3 },
    { id: 6, name: "Content Engine", budget: 75000, department_id: 3 },
    { id: 7, name: "Onboarding Revamp", budget: 40000, department_id: 4 },
    { id: 8, name: "Compliance Audit", budget: 110000, department_id: 5 }
  ]
};

const hrEmployeeProjects: SeedTable = {
  name: "employee_projects",
  columns: ["employee_id", "project_id", "role"],
  rows: [
    { employee_id: 1, project_id: 1, role: "Lead" },
    { employee_id: 3, project_id: 1, role: "Member" },
    { employee_id: 6, project_id: 1, role: "Member" },
    { employee_id: 2, project_id: 2, role: "Lead" },
    { employee_id: 4, project_id: 2, role: "Member" },
    { employee_id: 5, project_id: 2, role: "Reviewer" },
    { employee_id: 7, project_id: 2, role: "Member" },
    { employee_id: 9, project_id: 3, role: "Lead" },
    { employee_id: 10, project_id: 3, role: "Member" },
    { employee_id: 13, project_id: 3, role: "Member" },
    { employee_id: 11, project_id: 4, role: "Lead" },
    { employee_id: 12, project_id: 4, role: "Member" },
    { employee_id: 14, project_id: 4, role: "Reviewer" },
    { employee_id: 15, project_id: 5, role: "Lead" },
    { employee_id: 16, project_id: 5, role: "Member" },
    { employee_id: 17, project_id: 6, role: "Lead" },
    { employee_id: 18, project_id: 6, role: "Member" },
    { employee_id: 15, project_id: 6, role: "Reviewer" },
    { employee_id: 19, project_id: 7, role: "Lead" },
    { employee_id: 20, project_id: 7, role: "Member" },
    { employee_id: 21, project_id: 7, role: "Member" },
    { employee_id: 22, project_id: 8, role: "Lead" },
    { employee_id: 23, project_id: 8, role: "Member" },
    { employee_id: 24, project_id: 8, role: "Reviewer" },
    { employee_id: 1, project_id: 4, role: "Advisor" },
    { employee_id: 8, project_id: 1, role: "Advisor" },
    { employee_id: 3, project_id: 3, role: "Advisor" },
    { employee_id: 9, project_id: 6, role: "Advisor" },
    { employee_id: 17, project_id: 2, role: "Advisor" },
    { employee_id: 22, project_id: 1, role: "Advisor" },
    { employee_id: 5, project_id: 8, role: "Advisor" }
  ]
};

const ecCustomers: SeedTable = {
  name: "customers",
  columns: ["id", "name", "email", "city", "country", "signup_date"],
  rows: [
    {
      id: 1,
      name: "Aarav Shah",
      email: "aarav.shah@example.com",
      city: "Mumbai",
      country: "India",
      signup_date: "2023-01-10"
    },
    {
      id: 2,
      name: "Bella Costa",
      email: "bella.costa@example.com",
      city: "Lisbon",
      country: "Portugal",
      signup_date: "2023-02-14"
    },
    {
      id: 3,
      name: "Chen Wei",
      email: "chen.wei@example.com",
      city: "Singapore",
      country: "Singapore",
      signup_date: "2023-03-01"
    },
    {
      id: 4,
      name: "Diana Prince",
      email: "diana.prince@example.com",
      city: "London",
      country: "UK",
      signup_date: "2023-03-22"
    },
    {
      id: 5,
      name: "Ethan Hunt",
      email: "ethan.hunt@example.com",
      city: "Mumbai",
      country: "India",
      signup_date: "2023-04-05"
    },
    {
      id: 6,
      name: "Fatima Noor",
      email: "fatima.noor@example.com",
      city: "Dubai",
      country: "UAE",
      signup_date: "2023-05-18"
    },
    {
      id: 7,
      name: "George Miller",
      email: "george.miller@example.com",
      city: "New York",
      country: "US",
      signup_date: "2023-06-02"
    },
    {
      id: 8,
      name: "Hana Sato",
      email: "hana.sato@example.com",
      city: "Tokyo",
      country: "Japan",
      signup_date: "2023-06-25"
    },
    {
      id: 9,
      name: "Ivan Petrov",
      email: "ivan.petrov@example.com",
      city: "Moscow",
      country: "Russia",
      signup_date: "2023-07-11"
    },
    {
      id: 10,
      name: "Julia Rossi",
      email: "julia.rossi@example.com",
      city: "Milan",
      country: "Italy",
      signup_date: "2023-08-03"
    },
    {
      id: 11,
      name: "Kofi Mensah",
      email: "kofi.mensah@example.com",
      city: "Accra",
      country: "Ghana",
      signup_date: "2023-08-19"
    },
    {
      id: 12,
      name: "Lena Fischer",
      email: "lena.fischer@example.com",
      city: "Berlin",
      country: "Germany",
      signup_date: "2023-09-07"
    },
    {
      id: 13,
      name: "Marco Diaz",
      email: "marco.diaz@example.com",
      city: "Madrid",
      country: "Spain",
      signup_date: "2023-09-28"
    },
    {
      id: 14,
      name: "Nina Kowalski",
      email: "nina.kowalski@example.com",
      city: "Warsaw",
      country: "Poland",
      signup_date: "2023-10-15"
    },
    {
      id: 15,
      name: "Omar Farouk",
      email: "omar.farouk@example.com",
      city: "Cairo",
      country: "Egypt",
      signup_date: "2023-11-02"
    },
    {
      id: 16,
      name: "Priya Nair",
      email: "priya.nair@example.com",
      city: "Bangalore",
      country: "India",
      signup_date: "2023-11-20"
    },
    {
      id: 17,
      name: "Quentin Blake",
      email: "quentin.blake@example.com",
      city: "Sydney",
      country: "Australia",
      signup_date: "2023-12-05"
    },
    {
      id: 18,
      name: "Rosa Silva",
      email: "rosa.silva@example.com",
      city: "São Paulo",
      country: "Brazil",
      signup_date: "2023-12-18"
    },
    {
      id: 19,
      name: "Samir Ali",
      email: "samir.ali@example.com",
      city: "Karachi",
      country: "Pakistan",
      signup_date: "2024-01-08"
    },
    {
      id: 20,
      name: "Tara Singh",
      email: "tara.singh@example.com",
      city: "Delhi",
      country: "India",
      signup_date: "2024-01-25"
    }
  ]
};

const ecProducts: SeedTable = {
  name: "products",
  columns: ["id", "name", "category", "price", "stock"],
  rows: [
    { id: 1, name: "Wireless Mouse", category: "Electronics", price: 25.5, stock: 120 },
    { id: 2, name: "USB-C Hub", category: "Electronics", price: 45.0, stock: 80 },
    { id: 3, name: "Mechanical Keyboard", category: "Electronics", price: 89.99, stock: 45 },
    { id: 4, name: "Noise-Cancel Headphones", category: "Electronics", price: 199.0, stock: 30 },
    { id: 5, name: "4K Webcam", category: "Electronics", price: 75.25, stock: 60 },
    { id: 6, name: "SQL Pocket Guide", category: "Books", price: 18.99, stock: 200 },
    { id: 7, name: "Database Design Handbook", category: "Books", price: 42.5, stock: 90 },
    { id: 8, name: "Clean Code", category: "Books", price: 35.0, stock: 150 },
    { id: 9, name: "Cotton T-Shirt", category: "Clothing", price: 15.99, stock: 300 },
    { id: 10, name: "Denim Jacket", category: "Clothing", price: 59.99, stock: 70 },
    { id: 11, name: "Running Shoes", category: "Sports", price: 110.0, stock: 55 },
    { id: 12, name: "Yoga Mat", category: "Sports", price: 22.5, stock: 140 }
  ]
};

const ecOrders: SeedTable = {
  name: "orders",
  columns: ["id", "customer_id", "order_date", "status", "total"],
  rows: [
    { id: 1, customer_id: 1, order_date: "2024-01-05", status: "delivered", total: 111.49 },
    { id: 2, customer_id: 2, order_date: "2024-01-08", status: "delivered", total: 45.0 },
    { id: 3, customer_id: 3, order_date: "2024-01-12", status: "shipped", total: 114.74 },
    { id: 4, customer_id: 4, order_date: "2024-01-15", status: "delivered", total: 199.0 },
    { id: 5, customer_id: 5, order_date: "2024-01-19", status: "cancelled", total: 35.0 },
    { id: 6, customer_id: 6, order_date: "2024-01-22", status: "delivered", total: 64.49 },
    { id: 7, customer_id: 7, order_date: "2024-01-26", status: "shipped", total: 152.75 },
    { id: 8, customer_id: 8, order_date: "2024-02-02", status: "delivered", total: 41.49 },
    { id: 9, customer_id: 9, order_date: "2024-02-06", status: "pending", total: 89.99 },
    { id: 10, customer_id: 10, order_date: "2024-02-09", status: "delivered", total: 77.5 },
    { id: 11, customer_id: 11, order_date: "2024-02-13", status: "delivered", total: 132.5 },
    { id: 12, customer_id: 12, order_date: "2024-02-17", status: "cancelled", total: 59.99 },
    { id: 13, customer_id: 13, order_date: "2024-02-21", status: "shipped", total: 25.5 },
    { id: 14, customer_id: 14, order_date: "2024-02-25", status: "delivered", total: 104.5 },
    { id: 15, customer_id: 15, order_date: "2024-03-01", status: "pending", total: 213.74 },
    { id: 16, customer_id: 16, order_date: "2024-03-05", status: "delivered", total: 60.49 },
    { id: 17, customer_id: 17, order_date: "2024-03-09", status: "shipped", total: 132.5 },
    { id: 18, customer_id: 18, order_date: "2024-03-13", status: "delivered", total: 96.0 },
    { id: 19, customer_id: 19, order_date: "2024-03-17", status: "cancelled", total: 42.5 },
    { id: 20, customer_id: 20, order_date: "2024-03-21", status: "delivered", total: 75.25 },
    { id: 21, customer_id: 1, order_date: "2024-03-25", status: "delivered", total: 170.49 },
    { id: 22, customer_id: 2, order_date: "2024-04-02", status: "pending", total: 89.99 },
    { id: 23, customer_id: 3, order_date: "2024-04-06", status: "delivered", total: 156.99 },
    { id: 24, customer_id: 4, order_date: "2024-04-10", status: "shipped", total: 35.0 },
    { id: 25, customer_id: 5, order_date: "2024-04-14", status: "delivered", total: 221.0 },
    { id: 26, customer_id: 6, order_date: "2024-04-18", status: "cancelled", total: 22.5 },
    { id: 27, customer_id: 7, order_date: "2024-04-22", status: "delivered", total: 199.0 },
    { id: 28, customer_id: 8, order_date: "2024-04-26", status: "pending", total: 114.74 },
    { id: 29, customer_id: 9, order_date: "2024-05-03", status: "delivered", total: 76.49 },
    { id: 30, customer_id: 10, order_date: "2024-05-07", status: "shipped", total: 152.75 },
    { id: 31, customer_id: 11, order_date: "2024-05-11", status: "delivered", total: 60.49 },
    { id: 32, customer_id: 12, order_date: "2024-05-15", status: "cancelled", total: 42.5 },
    { id: 33, customer_id: 13, order_date: "2024-05-19", status: "delivered", total: 133.49 },
    { id: 34, customer_id: 14, order_date: "2024-05-23", status: "pending", total: 96.0 },
    { id: 35, customer_id: 15, order_date: "2024-05-27", status: "delivered", total: 213.74 },
    { id: 36, customer_id: 16, order_date: "2024-06-03", status: "shipped", total: 45.0 },
    { id: 37, customer_id: 17, order_date: "2024-06-07", status: "delivered", total: 170.49 },
    { id: 38, customer_id: 18, order_date: "2024-06-11", status: "cancelled", total: 35.0 },
    { id: 39, customer_id: 19, order_date: "2024-06-15", status: "delivered", total: 89.99 },
    { id: 40, customer_id: 20, order_date: "2024-06-19", status: "pending", total: 132.5 }
  ]
};

const ecOrderItemsRows: Array<Record<string, unknown>> = [];
{
  let itemId = 1;
  for (const order of ecOrders.rows) {
    const itemCount = (Number(order.id) % 3) + 1;
    for (let i = 0; i < itemCount; i++) {
      const productId = ((Number(order.id) * 7 + i * 5) % 12) + 1;
      const product = ecProducts.rows.find((p) => p.id === productId)!;
      const quantity = ((Number(order.id) + i * 3) % 4) + 1;
      ecOrderItemsRows.push({
        id: itemId++,
        order_id: order.id,
        product_id: productId,
        quantity,
        unit_price: product.price
      });
    }
  }
}

const ecOrderItems: SeedTable = {
  name: "order_items",
  columns: ["id", "order_id", "product_id", "quantity", "unit_price"],
  rows: ecOrderItemsRows
};

const ecPayments: SeedTable = {
  name: "payments",
  columns: ["id", "order_id", "amount", "method", "status", "paid_date"],
  rows: [
    {
      id: 1,
      order_id: 1,
      amount: 111.49,
      method: "card",
      status: "completed",
      paid_date: "2024-01-05"
    },
    {
      id: 2,
      order_id: 2,
      amount: 45.0,
      method: "paypal",
      status: "completed",
      paid_date: "2024-01-08"
    },
    {
      id: 3,
      order_id: 4,
      amount: 199.0,
      method: "card",
      status: "completed",
      paid_date: "2024-01-16"
    },
    { id: 4, order_id: 5, amount: 35.0, method: null, status: "refunded", paid_date: null },
    {
      id: 5,
      order_id: 6,
      amount: 64.49,
      method: "upi",
      status: "completed",
      paid_date: "2024-01-23"
    },
    {
      id: 6,
      order_id: 8,
      amount: 41.49,
      method: "card",
      status: "completed",
      paid_date: "2024-02-03"
    },
    { id: 7, order_id: 9, amount: 89.99, method: "paypal", status: "pending", paid_date: null },
    {
      id: 8,
      order_id: 10,
      amount: 77.5,
      method: "card",
      status: "completed",
      paid_date: "2024-02-10"
    },
    {
      id: 9,
      order_id: 11,
      amount: 132.5,
      method: "bank_transfer",
      status: "completed",
      paid_date: "2024-02-14"
    },
    { id: 10, order_id: 12, amount: 59.99, method: null, status: "failed", paid_date: null },
    {
      id: 11,
      order_id: 14,
      amount: 104.5,
      method: "card",
      status: "completed",
      paid_date: "2024-02-26"
    },
    { id: 12, order_id: 15, amount: 213.74, method: "upi", status: "pending", paid_date: null },
    {
      id: 13,
      order_id: 16,
      amount: 60.49,
      method: "card",
      status: "completed",
      paid_date: "2024-03-06"
    },
    {
      id: 14,
      order_id: 18,
      amount: 96.0,
      method: "paypal",
      status: "completed",
      paid_date: "2024-03-14"
    },
    {
      id: 15,
      order_id: 20,
      amount: 75.25,
      method: "card",
      status: "completed",
      paid_date: "2024-03-22"
    },
    {
      id: 16,
      order_id: 21,
      amount: 170.49,
      method: "upi",
      status: "completed",
      paid_date: "2024-03-26"
    },
    {
      id: 17,
      order_id: 23,
      amount: 156.99,
      method: "card",
      status: "completed",
      paid_date: "2024-04-07"
    },
    {
      id: 18,
      order_id: 25,
      amount: 221.0,
      method: "bank_transfer",
      status: "completed",
      paid_date: "2024-04-15"
    },
    { id: 19, order_id: 26, amount: 22.5, method: null, status: "refunded", paid_date: null },
    {
      id: 20,
      order_id: 27,
      amount: 199.0,
      method: "card",
      status: "completed",
      paid_date: "2024-04-23"
    },
    {
      id: 21,
      order_id: 29,
      amount: 76.49,
      method: "paypal",
      status: "completed",
      paid_date: "2024-05-04"
    },
    {
      id: 22,
      order_id: 31,
      amount: 60.49,
      method: "card",
      status: "completed",
      paid_date: "2024-05-12"
    },
    { id: 23, order_id: 33, amount: 133.49, method: "upi", status: "pending", paid_date: null },
    {
      id: 24,
      order_id: 35,
      amount: 213.74,
      method: "card",
      status: "completed",
      paid_date: "2024-05-28"
    },
    {
      id: 25,
      order_id: 37,
      amount: 170.49,
      method: "paypal",
      status: "completed",
      paid_date: "2024-06-08"
    },
    { id: 26, order_id: 39, amount: 89.99, method: "card", status: "failed", paid_date: null },
    {
      id: 27,
      order_id: 40,
      amount: 132.5,
      method: "bank_transfer",
      status: "pending",
      paid_date: null
    },
    {
      id: 28,
      order_id: 3,
      amount: 114.74,
      method: "card",
      status: "completed",
      paid_date: "2024-01-13"
    }
  ]
};

const ecPromotions: SeedTable = {
  name: "promotions",
  columns: ["id", "name", "discount_pct", "start_date", "end_date"],
  rows: []
};

const uniStudents: SeedTable = {
  name: "students",
  columns: ["id", "name", "email", "city", "country", "enrollment_date", "gpa"],
  rows: [
    {
      id: 1,
      name: "Aarav Menon",
      email: "aarav.menon@example.com",
      city: "Pune",
      country: "India",
      enrollment_date: "2021-08-15",
      gpa: 3.82
    },
    {
      id: 2,
      name: "Bella Fontaine",
      email: "bella.fontaine@example.com",
      city: "Lyon",
      country: "France",
      enrollment_date: "2021-09-01",
      gpa: 3.45
    },
    {
      id: 3,
      name: "李明",
      email: "weili@example.com",
      city: "Shanghai",
      country: "China",
      enrollment_date: "2020-07-20",
      gpa: 3.91
    },
    {
      id: 4,
      name: "Diya Krishnan",
      email: "diya.k@example.com",
      city: "Chennai",
      country: "India",
      enrollment_date: "2022-01-10",
      gpa: 3.28
    },
    {
      id: 5,
      name: "Elias Berg",
      email: null,
      city: "Oslo",
      country: "Norway",
      enrollment_date: "2019-08-25",
      gpa: 3.67
    },
    {
      id: 6,
      name: "Fatou Diallo",
      email: "fatou.d@example.com",
      city: "Dakar",
      country: "Senegal",
      enrollment_date: "2022-08-30",
      gpa: 3.54
    },
    {
      id: 7,
      name: "Zoë Müller",
      email: "zoe.mueller@example.com",
      city: "Berlin",
      country: "Germany",
      enrollment_date: "2020-10-05",
      gpa: 3.73
    },
    {
      id: 8,
      name: "Gabriel Santos",
      email: "gabriel.s@example.com",
      city: "São Paulo",
      country: "Brazil",
      enrollment_date: "2023-02-15",
      gpa: null
    },
    {
      id: 9,
      name: "Łukasz Nowak",
      email: "lukasz.n@example.com",
      city: "Warsaw",
      country: "Poland",
      enrollment_date: "2021-03-01",
      gpa: 3.39
    },
    {
      id: 10,
      name: "Hana Kobayashi",
      email: "hana.k@example.com",
      city: "Tokyo",
      country: "Japan",
      enrollment_date: "2022-04-18",
      gpa: 3.88
    },
    {
      id: 11,
      name: "Idris Rahman",
      email: null,
      city: "Dubai",
      country: "UAE",
      enrollment_date: "2023-09-10",
      gpa: 3.12
    },
    {
      id: 12,
      name: "José García",
      email: "jose.garcia@example.com",
      city: "Madrid",
      country: "Spain",
      enrollment_date: "2020-11-22",
      gpa: 3.59
    },
    {
      id: 13,
      name: "Kavya Iyer",
      email: "kavya.iyer@example.com",
      city: "Bangalore",
      country: "India",
      enrollment_date: "2024-02-29",
      gpa: 3.95
    },
    {
      id: 14,
      name: "Liam O'Brien",
      email: "liam.obrien@example.com",
      city: "Dublin",
      country: "Ireland",
      enrollment_date: "2021-06-14",
      gpa: 3.21
    },
    {
      id: 15,
      name: "Maya Petrova",
      email: "maya.p@example.com",
      city: "Sofia",
      country: "Bulgaria",
      enrollment_date: "2022-10-03",
      gpa: null
    },
    {
      id: 16,
      name: "Nikhil Verma",
      email: "nikhil.v@example.com",
      city: "Delhi",
      country: "India",
      enrollment_date: "2019-12-01",
      gpa: 3.77
    },
    {
      id: 17,
      name: "Omar Al-Farsi",
      email: null,
      city: "Muscat",
      country: "Oman",
      enrollment_date: "2023-01-25",
      gpa: 2.98
    },
    {
      id: 18,
      name: "Priya Nambiar",
      email: "priya.n@example.com",
      city: "Kochi",
      country: "India",
      enrollment_date: "2021-05-19",
      gpa: 3.64
    },
    {
      id: 19,
      name: "Quinn Sullivan",
      email: "quinn.s@example.com",
      city: "Boston",
      country: "US",
      enrollment_date: "2020-08-08",
      gpa: 3.33
    },
    {
      id: 20,
      name: "Rosa Jiménez",
      email: "rosa.j@example.com",
      city: "Mexico City",
      country: "Mexico",
      enrollment_date: "2022-06-27",
      gpa: 3.48
    },
    {
      id: 21,
      name: "Sam Okafor",
      email: "sam.okafor@example.com",
      city: "Lagos",
      country: "Nigeria",
      enrollment_date: "2023-04-12",
      gpa: 3.71
    },
    {
      id: 22,
      name: "Tara Lindqvist",
      email: "tara.l@example.com",
      city: "Stockholm",
      country: "Sweden",
      enrollment_date: "2024-02-28",
      gpa: null
    },
    {
      id: 23,
      name: "Umar Sheikh",
      email: null,
      city: "Karachi",
      country: "Pakistan",
      enrollment_date: "2021-11-30",
      gpa: 3.05
    },
    {
      id: 24,
      name: "Valentina Rossi",
      email: "valentina.r@example.com",
      city: "Rome",
      country: "Italy",
      enrollment_date: "2020-09-14",
      gpa: 3.86
    },
    {
      id: 25,
      name: "Wei Chen",
      email: "wei.chen@example.com",
      city: "Singapore",
      country: "Singapore",
      enrollment_date: "2022-02-21",
      gpa: 3.52
    },
    {
      id: 26,
      name: "Ximena Torres",
      email: "ximena.t@example.com",
      city: "Lima",
      country: "Peru",
      enrollment_date: "2023-07-08",
      gpa: 3.19
    },
    {
      id: 27,
      name: "Yusuf Demir",
      email: "yusuf.d@example.com",
      city: "Istanbul",
      country: "Turkey",
      enrollment_date: "2021-04-05",
      gpa: 3.44
    },
    {
      id: 28,
      name: "Zara Ahmed",
      email: "zara.ahmed@example.com",
      city: "Cairo",
      country: "Egypt",
      enrollment_date: "2024-01-17",
      gpa: 3.9
    },
    {
      id: 29,
      name: "Anders Larsen",
      email: null,
      city: "Copenhagen",
      country: "Denmark",
      enrollment_date: "2022-12-05",
      gpa: null
    },
    {
      id: 30,
      name: "美玲",
      email: "mei.chen@example.com",
      city: "Taipei",
      country: "Taiwan",
      enrollment_date: "2020-03-11",
      gpa: 3.76
    },
    {
      id: 31,
      name: "Elena Popescu",
      email: "elena.p@example.com",
      city: "Bucharest",
      country: "Romania",
      enrollment_date: "2023-10-23",
      gpa: 3.37
    },
    {
      id: 32,
      name: "Finn O'Sullivan",
      email: "finn.os@example.com",
      city: "Galway",
      country: "Ireland",
      enrollment_date: "2021-08-30",
      gpa: 3.58
    },
    {
      id: 33,
      name: "Gita Sharma",
      email: "gita.sharma@example.com",
      city: "Jaipur",
      country: "India",
      enrollment_date: "2019-12-31",
      gpa: 3.83
    },
    {
      id: 34,
      name: "Hugo Bernard",
      email: "hugo.b@example.com",
      city: "Paris",
      country: "France",
      enrollment_date: "2022-09-19",
      gpa: 3.26
    },
    {
      id: 35,
      name: "Ingrid Johansson",
      email: null,
      city: "Oslo",
      country: "Norway",
      enrollment_date: "2023-05-02",
      gpa: 3.69
    },
    {
      id: 36,
      name: "Jamal Carter",
      email: "jamal.c@example.com",
      city: "Chicago",
      country: "US",
      enrollment_date: "2024-02-29",
      gpa: null
    }
  ]
};

const uniCourses: SeedTable = {
  name: "courses",
  columns: ["id", "name", "department", "credits"],
  rows: [
    { id: 1, name: "Intro to Programming", department: "Computer Science", credits: 4 },
    { id: 2, name: "Database Systems", department: "Computer Science", credits: 3 },
    { id: 3, name: "Algorithms", department: "Computer Science", credits: 4 },
    { id: 4, name: "Linear Algebra", department: "Mathematics", credits: 3 },
    { id: 5, name: "Calculus II", department: "Mathematics", credits: 4 },
    { id: 6, name: "World History", department: "Humanities", credits: 3 },
    { id: 7, name: "Modern Physics", department: "Sciences", credits: 4 },
    { id: 8, name: "Organic Chemistry", department: "Sciences", credits: 4 },
    { id: 9, name: "Marketing Basics", department: "Business", credits: 3 },
    { id: 10, name: "Financial Accounting", department: "Business", credits: 3 }
  ]
};

const uniEnrollmentsRows: Array<Record<string, unknown>> = [];
{
  const SEMESTERS = ["Fall 2023", "Spring 2024", "Fall 2024"];
  const GRADES = ["A", "B", "C", "D", "F"];
  let enrId = 1;
  let sIdx = 0;
  for (let courseId = 1; courseId <= 10; courseId++) {
    const seatCount = 6 + (courseId % 4);
    for (let i = 0; i < seatCount; i++) {
      const studentId = ((sIdx * 7 + courseId * 3 + i * 5) % 35) + 1;
      sIdx++;
      const semester = SEMESTERS[(enrId + courseId) % 3];
      const gradeRoll = (enrId * 11 + courseId) % 10;
      const grade = gradeRoll === 0 ? null : GRADES[gradeRoll % 5];
      const month = 1 + ((enrId * 5 + courseId) % 12);
      const day = 1 + ((enrId * 3 + courseId) % 27);
      const year = enrId % 4 === 0 ? 2023 : 2024;
      uniEnrollmentsRows.push({
        id: enrId++,
        student_id: studentId,
        course_id: courseId,
        semester,
        grade,
        enrolled_date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
      });
    }
  }
  uniEnrollmentsRows.push(
    {
      id: enrId++,
      student_id: 13,
      course_id: 2,
      semester: "Spring 2024",
      grade: "A",
      enrolled_date: "2024-02-29"
    },
    {
      id: enrId++,
      student_id: 33,
      course_id: 5,
      semester: "Fall 2023",
      grade: "B",
      enrolled_date: "2019-12-31"
    },
    {
      id: enrId++,
      student_id: 36,
      course_id: 1,
      semester: "Spring 2024",
      grade: null,
      enrolled_date: "2024-02-29"
    },
    {
      id: enrId++,
      student_id: 28,
      course_id: 8,
      semester: "Fall 2024",
      grade: "A",
      enrolled_date: "2024-09-01"
    },
    {
      id: enrId++,
      student_id: 999,
      course_id: 4,
      semester: "Fall 2023",
      grade: "C",
      enrolled_date: "2023-08-20"
    },
    {
      id: enrId++,
      student_id: 10,
      course_id: 999,
      semester: "Spring 2024",
      grade: "B",
      enrolled_date: "2024-01-15"
    }
  );
}

const uniEnrollments: SeedTable = {
  name: "enrollments",
  columns: ["id", "student_id", "course_id", "semester", "grade", "enrolled_date"],
  rows: uniEnrollmentsRows
};

const uniScholarships: SeedTable = {
  name: "scholarships",
  columns: ["id", "student_id", "amount", "award_date"],
  rows: []
};

const finAccounts: SeedTable = {
  name: "accounts",
  columns: ["id", "name", "type", "balance", "opened_date"],
  rows: [
    {
      id: 1,
      name: "Alice Checking",
      type: "checking",
      balance: 12500.75,
      opened_date: "2019-03-15"
    },
    { id: 2, name: "Bob Savings", type: "savings", balance: 84320.1, opened_date: "2018-06-01" },
    {
      id: 3,
      name: "Carol Business",
      type: "business",
      balance: -2300.5,
      opened_date: "2021-01-20"
    },
    { id: 4, name: "David Zero", type: "checking", balance: 0.0, opened_date: "2024-02-29" },
    { id: 5, name: "Emma Vault", type: "savings", balance: 152340.0, opened_date: "2017-11-30" },
    { id: 6, name: "Frank Credit", type: "credit", balance: -8750.25, opened_date: "2020-05-10" },
    {
      id: 7,
      name: "Grace Checking",
      type: "checking",
      balance: 3421.99,
      opened_date: "2023-12-31"
    },
    { id: 8, name: "Henry Biz", type: "business", balance: 98765.43, opened_date: "2022-07-04" }
  ]
};

const finTransactionsRows: Array<Record<string, unknown>> = [];
{
  const KINDS = ["credit", "debit"];
  const DESC = [
    "Salary deposit",
    "Rent payment",
    "Café Müller",
    "",
    "Zürich Books",
    "Grocery run",
    "Utility bill",
    "Transfer in",
    "Transfer out",
    "ATM withdrawal",
    "Online purchase",
    "Refund",
    "Interest earned",
    "Fee charged",
    "São Paulo Market",
    "Москва Store",
    "Subscription",
    "Invoice payment",
    "Cash deposit",
    "Card payment",
    null
  ];
  let txId = 1;
  for (let accountId = 1; accountId <= 8; accountId++) {
    const txCount = accountId === 5 ? 14 : accountId === 8 ? 3 : 5 + (accountId % 3);
    for (let i = 0; i < txCount; i++) {
      const amountRoll = ((txId * 37 + accountId * 13) % 900) + 5;
      const amount = (amountRoll / 10) * (txId % 7 === 0 ? -1 : 1) + (txId % 3) * 0.05;
      const kind = KINDS[txId % 2];
      const month = 1 + (txId % 12);
      const day = 1 + ((txId * 5 + accountId) % 27);
      const year = txId % 5 === 0 ? 2023 : 2024;
      const desc = DESC[txId % DESC.length];
      finTransactionsRows.push({
        id: txId++,
        account_id: accountId,
        amount: Math.abs(amount),
        type: kind,
        description: desc,
        transacted_at: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
      });
    }
  }
  finTransactionsRows.push(
    {
      id: txId++,
      account_id: 4,
      amount: 100.0,
      type: "credit",
      description: "Opening deposit",
      transacted_at: "2024-02-29"
    },
    {
      id: txId++,
      account_id: 7,
      amount: 250.5,
      type: "debit",
      description: "Year-end fee",
      transacted_at: "2023-12-31"
    },
    {
      id: txId++,
      account_id: 1,
      amount: 500.0,
      type: "credit",
      description: "New year bonus",
      transacted_at: "2024-01-01"
    }
  );
}

const finTransactions: SeedTable = {
  name: "transactions",
  columns: ["id", "account_id", "amount", "type", "description", "transacted_at"],
  rows: finTransactionsRows
};

export const SEED_SCHEMAS: Record<string, SeedSchema> = {
  hr: { tables: [hrDepartments, hrEmployees, hrProjects, hrEmployeeProjects] },
  ecommerce: {
    tables: [ecCustomers, ecProducts, ecOrders, ecOrderItems, ecPayments, ecPromotions]
  },
  university: { tables: [uniStudents, uniCourses, uniEnrollments, uniScholarships] },
  finance: { tables: [finAccounts, finTransactions] }
};

export const SEED_ROW_COUNTS: Record<string, Record<string, number>> = {
  hr: {
    departments: hrDepartments.rows.length,
    employees: hrEmployees.rows.length,
    projects: hrProjects.rows.length,
    employee_projects: hrEmployeeProjects.rows.length
  },
  ecommerce: {
    customers: ecCustomers.rows.length,
    products: ecProducts.rows.length,
    orders: ecOrders.rows.length,
    order_items: ecOrderItems.rows.length,
    payments: ecPayments.rows.length,
    promotions: ecPromotions.rows.length
  },
  university: {
    students: uniStudents.rows.length,
    courses: uniCourses.rows.length,
    enrollments: uniEnrollments.rows.length,
    scholarships: uniScholarships.rows.length
  },
  finance: {
    accounts: finAccounts.rows.length,
    transactions: finTransactions.rows.length
  }
};
