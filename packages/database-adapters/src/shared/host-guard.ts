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

// Extracts an IPv4 address embedded in an IPv6 literal, covering both the
// dotted (::ffff:169.254.1.1) and hexadecimal (::ffff:a9fe:0101) mapped forms
// plus IPv4-compatible (::169.254.1.1) addresses.
function embeddedIpv4(host: string): string | null {
  const h = host.toLowerCase();
  const dotted = /^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (dotted) return dotted[1]!;
  const hex = /^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (hex) {
    const hi = parseInt(hex[1]!, 16);
    const lo = parseInt(hex[2]!, 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function isIpv6LinkLocalOrMetadata(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::1" || h === "fd00:ec2::254") return true;
  // fe80::/10 link-local — first hextet ranges fe80 through febf.
  const first = /^[0-9a-f]{1,4}:/.exec(h)?.[0];
  if (first) {
    const v = parseInt(first.slice(0, -1), 16);
    if (v >= 0xfe80 && v <= 0xfebf) return true;
  }
  const embedded = embeddedIpv4(h);
  if (embedded && isLinkLocalIpv4(embedded)) return true;
  return false;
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
