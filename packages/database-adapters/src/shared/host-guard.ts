import { AdapterError } from "./errors.js";

const BLOCKED_EXACT_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal"
]);

function isLinkLocalIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 169 && b === 254;
}

function isIpv6LinkLocalOrMetadata(host: string): boolean {
  const h = host.toLowerCase();
  return h === "::1" || h === "fe80::" || h.startsWith("fe80:") || h === "fd00:ec2::254";
}

export function isBlockedHost(host: string): boolean {
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!normalized) return true;
  if (BLOCKED_EXACT_HOSTS.has(normalized)) return true;
  if (isLinkLocalIpv4(normalized)) return true;
  if (isIpv6LinkLocalOrMetadata(normalized)) return true;
  return false;
}

export function assertHostAllowed(host: string): void {
  if (isBlockedHost(host)) {
    throw new AdapterError(
      "blocked_destination",
      "The requested database host is not an allowed destination."
    );
  }
}

export function mongoUriHost(uri: string): string | null {
  try {
    const u = new URL(uri);
    return u.hostname || null;
  } catch {
    const m = /^[a-z+]+:\/\/([^/?@]+@)?([^/:?]+)/i.exec(uri);
    return m?.[2] ?? null;
  }
}
