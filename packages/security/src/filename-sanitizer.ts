import { randomUUID } from "node:crypto";
import path from "node:path";

export function generateStorageFilename(extension: string): string {
  const safeExt = extension.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  return `${randomUUID()}${safeExt ? `.${safeExt}` : ""}`;
}

export function sanitizeDisplayFilename(rawName: string): string {
  const segments = rawName.split(/[/\\]+/).filter(Boolean);
  const lastSegment = segments.length > 0 ? segments[segments.length - 1]! : "";
  const base = path.basename(lastSegment);

  const stripped = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\.\.+/g, ".")
    .trim();

  const truncated = stripped.slice(0, 255);
  const isOnlyDotsOrEmpty = /^\.*$/.test(truncated);
  return !isOnlyDotsOrEmpty ? truncated : "upload";
}

export function isPathWithinRoot(candidatePath: string, root: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(root, candidatePath);
  return (
    resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`)
  );
}
