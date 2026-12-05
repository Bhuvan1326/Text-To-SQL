import { randomUUID } from "node:crypto";
import path from "node:path";

/**
 * The client-supplied filename is NEVER used as a filesystem path
 * (docs/THREAT_MODEL.md T5). This module generates a random, safe
 * server-side storage name and separately produces a sanitized
 * *display* name for the UI.
 */

/** Generates a random, collision-resistant filename for on-disk storage. Ignores client input entirely. */
export function generateStorageFilename(extension: string): string {
  const safeExt = extension.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  return `${randomUUID()}${safeExt ? `.${safeExt}` : ""}`;
}

/**
 * Produces a sanitized version of a client-supplied filename safe to show
 * in the UI (never used for filesystem access). Strips path separators,
 * null bytes, control characters, and collapses whitespace.
 */
export function sanitizeDisplayFilename(rawName: string): string {
  // Split on BOTH separators manually before basename-ing: path.basename on
  // POSIX does not treat backslashes as separators, which would otherwise
  // let a Windows-style traversal string ("..\\..\\x") survive intact.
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

/**
 * Returns true if a path, once resolved, would escape the given root
 * directory. Used as a defense-in-depth check even though storage
 * filenames are always server-generated (never derived from client input).
 */
export function isPathWithinRoot(candidatePath: string, root: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(root, candidatePath);
  return (
    resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`)
  );
}
