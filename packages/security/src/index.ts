/**
 * @querypilot/security
 *
 * Sensitive-column detection, filename sanitization, MIME/magic-byte
 * verification, and rate limiting. Each module ships with tests covering
 * the adversarial cases from docs/THREAT_MODEL.md.
 */
export * from "./sensitive-column-detector.js";
export * from "./filename-sanitizer.js";
export * from "./mime-verifier.js";
export * from "./rate-limiter.js";

export const PACKAGE_NAME = "@querypilot/security";
