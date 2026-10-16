import { createHash, timingSafeEqual } from 'node:crypto';
import { BlockList, isIPv4, isIPv6 } from 'node:net';

/** Constant-time token comparison. Both sides are hashed first so lengths never leak through timing. */
export const tokenMatches = (given: string, expected: string): boolean => {
  if (given.length === 0 || expected.length === 0) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
};

export type IpCheck = (ip: string | undefined) => boolean;

/**
 * Parses WEBHOOK_ALLOWED_IPS (comma list of IPs or CIDRs, e.g. "203.0.113.7,198.51.100.0/24").
 * Returns null when the list is empty (no IP restriction). Throws on invalid entries so startup fails.
 */
export const parseIpAllowlist = (spec: string): IpCheck | null => {
  const entries = spec.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (entries.length === 0) return null;

  // BlockList.check() == "address matches a rule"; here the rules are the allowed addresses/subnets.
  const rules = new BlockList();
  for (const entry of entries) {
    const [addr, prefix] = entry.split('/');
    if (addr === undefined) throw new Error(`WEBHOOK_ALLOWED_IPS: invalid entry "${entry}"`);
    if (isIPv4(addr)) {
      if (prefix === undefined) rules.addAddress(addr, 'ipv4');
      else rules.addSubnet(addr, parsePrefix(entry, prefix, 32), 'ipv4');
    } else if (isIPv6(addr)) {
      if (prefix === undefined) rules.addAddress(addr, 'ipv6');
      else rules.addSubnet(addr, parsePrefix(entry, prefix, 128), 'ipv6');
    } else {
      throw new Error(`WEBHOOK_ALLOWED_IPS: invalid entry "${entry}"`);
    }
  }

  return (ip) => {
    if (!ip) return false;
    const normalized = ip.startsWith('::ffff:') && isIPv4(ip.slice(7)) ? ip.slice(7) : ip;
    if (isIPv4(normalized)) return rules.check(normalized, 'ipv4');
    if (isIPv6(normalized)) return rules.check(normalized, 'ipv6');
    return false;
  };
};

const parsePrefix = (entry: string, prefix: string, max: number): number => {
  const n = Number(prefix);
  if (!/^\d+$/.test(prefix) || !Number.isInteger(n) || n < 0 || n > max) {
    throw new Error(`WEBHOOK_ALLOWED_IPS: invalid prefix in "${entry}"`);
  }
  return n;
};
