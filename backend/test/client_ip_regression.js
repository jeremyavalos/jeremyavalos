'use strict';

const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.RAILWAY_ENVIRONMENT_ID = 'test-environment';
delete process.env.RAILWAY_PUBLIC_EDGE_ONLY;

const app = require('../src/index');
const { getClientIpDetails } = app;
const request = (headers, remoteAddress = '100.64.0.2') => ({ headers, socket: { remoteAddress } });
const unresolved = { ip: null, source: 'unverified-ingress' };
const forged = {
  host: 'jeremyavalos-production.up.railway.app',
  'x-railway-edge': 'test1',
  'x-forwarded-proto': 'https',
  'x-real-ip': '198.51.100.10',
  'x-forwarded-for': '198.51.100.11',
  'cf-connecting-ip': '198.51.100.12',
  forwarded: 'for=198.51.100.13'
};

for (const peer of ['100.64.0.2', '84.17.1.4', '152.233.1.4', '10.0.0.2', 'fd12::2', '127.0.0.1', '2001:db8::1']) {
  assert.deepEqual(getClientIpDetails(request(forged, peer)), unresolved);
  assert.equal(app.get('trust proxy fn')(peer, 0), false);
}

process.env.RAILWAY_PUBLIC_EDGE_ONLY = '1';
// Model the headers at the container after the public edge. Railway's edge behavior is tested separately in staging.
for (const [value, expected] of [['203.0.113.44', '203.0.113.44'], ['2001:db8::44', '2001:db8::44'], [' ::FFFF:203.0.113.44 ', '203.0.113.44']]) {
  assert.deepEqual(getClientIpDetails(request({ ...forged, 'x-real-ip': value })), { ip: expected, source: 'x-real-ip' });
}
for (const value of [undefined, '', 'invalid', '198.51.100.1:443', '198.51.100.1, 198.51.100.2', ['198.51.100.1']]) {
  assert.deepEqual(getClientIpDetails(request({ ...forged, 'x-real-ip': value })), unresolved);
}
// With validated Cloudflare IPv4, Railway has already promoted the visitor IP into X-Real-IP.
assert.deepEqual(getClientIpDetails(request({ 'x-real-ip': '192.0.2.27', 'cf-connecting-ip': '192.0.2.27' })), { ip: '192.0.2.27', source: 'x-real-ip' });
// With an upstream IPv6 proxy the edge may see only that proxy. CF headers never override it.
assert.deepEqual(getClientIpDetails(request({ 'x-real-ip': '2001:db8::99', 'cf-connecting-ip': '192.0.2.27' })), { ip: '2001:db8::99', source: 'x-real-ip' });
assert.equal(app.get('trust proxy fn')('100.64.0.2', 0), true);
assert.equal(app.get('trust proxy fn')('100.64.0.2', 1), false);
delete process.env.RAILWAY_PUBLIC_EDGE_ONLY;
console.log('Public-edge X-Real-IP, IPv4/IPv6, Cloudflare precedence and private forwarded-header isolation passed');
