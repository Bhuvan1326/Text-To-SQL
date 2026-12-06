export type DetectedFileKind = "sqlite" | "csv" | "sql" | "json" | "unknown";

const SQLITE_MAGIC = Buffer.from("SQLite format 3\u0000", "binary");

export function detectFileKind(buffer: Buffer): DetectedFileKind {
  if (
    buffer.length >= SQLITE_MAGIC.length &&
    buffer.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)
  ) {
    return "sqlite";
  }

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
    Buffer.from([0x4d, 0x5a]),
    Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
    Buffer.from([0xca, 0xfe, 0xba, 0xbe]),
    Buffer.from([0x50, 0x4b, 0x03, 0x04])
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
