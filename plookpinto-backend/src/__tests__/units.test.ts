import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { consumeExportLink, EXPORT_LINK_TTL_MS, issueExportLink, _resetExportLinksForTests } from '../payments/export-links.js';
import { parseIpAllowlist, tokenMatches } from '../payments/webhook-guard.js';
import { checkConfig } from '../config.js';

describe('export links (one-time, 60 s)', () => {
  it('a link works once, within its TTL', () => {
    _resetExportLinksForTests();
    const t0 = 1_000_000;
    const token = issueExportLink(7, 'pending', t0);
    assert.ok(token && token.length === 43);
    assert.deepEqual(consumeExportLink(token, t0 + 1000), { adminId: 7, status: 'pending' });
    assert.equal(consumeExportLink(token, t0 + 1000), null, 'second use');
  });

  it('expired link is rejected and removed', () => {
    _resetExportLinksForTests();
    const t0 = 1_000_000;
    const token = issueExportLink(7, 'failed', t0);
    assert.ok(token);
    assert.equal(consumeExportLink(token, t0 + EXPORT_LINK_TTL_MS), null);
    assert.equal(consumeExportLink(token, t0), null);
  });

  it('unknown, empty and oversized tokens are rejected', () => {
    _resetExportLinksForTests();
    assert.equal(consumeExportLink(''), null);
    assert.equal(consumeExportLink('x'.repeat(200)), null);
    assert.equal(consumeExportLink('nope'), null);
  });

  it('tokens are random and unique', () => {
    _resetExportLinksForTests();
    const a = issueExportLink(1, 'pending');
    const b = issueExportLink(1, 'pending');
    assert.notEqual(a, b);
  });
});

describe('webhook token and IP allowlist', () => {
  it('tokenMatches is exact and rejects empty values', () => {
    assert.equal(tokenMatches('abc', 'abc'), true);
    assert.equal(tokenMatches('abc', 'abcd'), false);
    assert.equal(tokenMatches('', ''), false);
    assert.equal(tokenMatches('', 'abc'), false);
  });

  it('empty spec means no restriction', () => {
    assert.equal(parseIpAllowlist(''), null);
    assert.equal(parseIpAllowlist(' , '), null);
  });

  it('IPv4 addresses, CIDR ranges and IPv4-mapped IPv6 addresses', () => {
    const ok = parseIpAllowlist('203.0.113.7, 198.51.100.0/24, 2001:db8::/32');
    assert.ok(ok);
    assert.equal(ok('203.0.113.7'), true);
    assert.equal(ok('198.51.100.200'), true);
    assert.equal(ok('198.51.101.1'), false);
    assert.equal(ok('::ffff:203.0.113.7'), true);
    assert.equal(ok('2001:db8::1'), true);
    assert.equal(ok('2001:db9::1'), false);
    assert.equal(ok(undefined), false);
  });

  it('invalid entries fail loudly', () => {
    assert.throws(() => parseIpAllowlist('not-an-ip'));
    assert.throws(() => parseIpAllowlist('203.0.113.0/40'));
    assert.throws(() => parseIpAllowlist('203.0.113.0/abc'));
  });
});

describe('startup config checks', () => {
  it('production without webhook token, public URL or Supabase URL is an error', () => {
    const r = checkConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://x' });
    assert.ok(r.errors.some((e) => e.includes('PAYMENT_WEBHOOK_TOKEN')));
    assert.ok(r.errors.some((e) => e.includes('PUBLIC_BASE_URL')));
    assert.ok(r.errors.some((e) => e.includes('SUPABASE_URL')));
  });

  it('production refuses ALLOW_MOCK_PAY=true', () => {
    const r = checkConfig({
      NODE_ENV: 'production', DATABASE_URL: 'x', SUPABASE_URL: 'https://p.supabase.co', PAYMENT_WEBHOOK_TOKEN: 't',
      PUBLIC_BASE_URL: 'https://pay.example.com', ALLOW_MOCK_PAY: 'true',
    });
    assert.deepEqual(r.errors, ['ALLOW_MOCK_PAY=true is not allowed in production']);
  });

  it('a complete production config has no errors', () => {
    const r = checkConfig({
      NODE_ENV: 'production', DATABASE_URL: 'x', SUPABASE_URL: 'https://p.supabase.co', PAYMENT_WEBHOOK_TOKEN: 't',
      PUBLIC_BASE_URL: 'https://pay.example.com', PAYMENT_PROVIDER: 'kbank-openapi', WEBHOOK_ALLOWED_IPS: '203.0.113.7',
    });
    assert.deepEqual(r.errors, []);
  });

  it('bad WEBHOOK_ALLOWED_IPS and TRUST_PROXY=true are errors', () => {
    const r = checkConfig({ DATABASE_URL: 'x', WEBHOOK_ALLOWED_IPS: 'garbage', TRUST_PROXY: 'true' });
    assert.equal(r.errors.length, 2);
  });
});
