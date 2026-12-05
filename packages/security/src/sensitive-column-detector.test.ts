import { describe, expect, it } from "vitest";

import { detectSensitiveColumns, isSensitiveColumnName } from "./sensitive-column-detector.js";

describe("isSensitiveColumnName", () => {
  it.each([
    "password",
    "user_password",
    "passwd",
    "api_key",
    "apiKey",
    "secret",
    "client_secret",
    "token",
    "auth_token",
    "ssn",
    "ssn_number",
    "aadhaar",
    "aadhaar_number",
    "pan",
    "pan_card",
    "phone",
    "phone_number",
    "email",
    "email_address",
    "address",
    "home_address",
    "medical",
    "medical_history",
    "salary",
    "annual_salary"
  ])("flags %s as sensitive", (name) => {
    expect(isSensitiveColumnName(name)).toBe(true);
  });

  it.each(["id", "name", "department_id", "hire_date", "city", "status", "amount"])(
    "does not flag %s as sensitive",
    (name) => {
      expect(isSensitiveColumnName(name)).toBe(false);
    }
  );
});

describe("detectSensitiveColumns", () => {
  it("returns only the sensitive subset, preserving order", () => {
    const result = detectSensitiveColumns(["id", "name", "salary", "email", "hire_date"]);
    expect(result).toEqual(["salary", "email"]);
  });

  it("returns an empty array when nothing is sensitive", () => {
    expect(detectSensitiveColumns(["id", "name"])).toEqual([]);
  });
});
