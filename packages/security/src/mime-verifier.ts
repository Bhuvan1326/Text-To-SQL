/**
 * Verifies uploaded file content against known magic bytes rather than
 * trusting the client-supplied filename extension or Content-Type header
 * (docs/THREAT_MODEL.md T14 — files renamed to look like a supported type).
 */

export type DetectedFileKind = "sqlite" | "csv" | "sql" | "json" | "unknown";

const SQLITE_MAGIC = Buffer.from("SQLite format 3\u0000", "binary");

/** Inspects file bytes and returns the detected kind, independent of filename/extension. */
export function detectFileKind(buffer: Buffer): DetectedFileKind {
  if (
    buffer.length >= SQLITE_MAGIC.length &&
    buffer.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)
  ) {
    return "sqlite";
  }

  // Refuse to treat any executable/binary format as a supported upload,
  // even if it happens to start with printable-looking bytes below.
  if (looksLikeExecutable(buffer)) {
    return "unknown";
  }

  const head = buffer.subarray(0, 4096).toString("utf-8").trimStart();

  if (head.startsWith("{") || head.startsWith("[")) {
    return "json";
  }

  if (/^\s*(create\s+table|--|\/\*)/i.test(head)) {
    return "sql";
  }

  // CSV heuristic: first non-empty line has at least one comma or tab and
  // no null bytes / control characters typical of binary content.
  const firstLine = head.split(/\r?\n/, 1)[0] ?? "";
  const hasBinaryMarkers = buffer.subarray(0, 4096).includes(0);
  if (!hasBinaryMarkers && (firstLine.includes(",") || firstLine.includes("\t"))) {
    return "csv";
  }

  return "unknown";
}

function looksLikeExecutable(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  const magicNumbers = [
    Buffer.from([0x4d, 0x5a]), // MZ - Windows PE
    Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF
    Buffer.from([0xca, 0xfe, 0xba, 0xbe]), // Mach-O / Java class (fat binary)
    Buffer.from([0x50, 0x4b, 0x03, 0x04]) // ZIP (also .jar, .docx, etc. — not an expected upload type)
  ];
  return magicNumbers.some((magic) => buffer.subarray(0, magic.length).equals(magic));
}

export interface UploadValidationOptions {
  maxSizeBytes: number;
  allowedKinds: readonly DetectedFileKind[];
}

export interface UploadValidationResult {
  ok: boolean;
  kind: DetectedFileKind;
  reason?: string;
}

/** Combines size and magic-byte checks into a single allow/deny decision. */
export function validateUpload(
  buffer: Buffer,
  options: UploadValidationOptions
): UploadValidationResult {
  if (buffer.byteLength === 0) {
    return { ok: false, kind: "unknown", reason: "The uploaded file is empty." };
  }
  if (buffer.byteLength > options.maxSizeBytes) {
    return {
      ok: false,
      kind: "unknown",
      reason: "The uploaded file exceeds the maximum allowed size."
    };
  }
  const kind = detectFileKind(buffer);
  if (!options.allowedKinds.includes(kind)) {
    return {
      ok: false,
      kind,
      reason: "The uploaded file's content does not match a supported, verified file type."
    };
  }
  return { ok: true, kind };
}
