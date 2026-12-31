import assert from 'node:assert/strict';
import test from 'node:test';
import {computeSecurityHeaders} from './securityHeaders';

test('computeSecurityHeaders preserves Web Serial, WebUSB, WASM, workers, and GitHub hosts', () => {
  const headers = computeSecurityHeaders({
    isProd: true,
    isHttps: true,
    cspMode: 'report-only',
  });

  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.match(headers['Permissions-Policy'], /serial=\(self\)/);
  assert.match(headers['Permissions-Policy'], /usb=\(self\)/);

  // HSTS omits includeSubDomains unless explicitly opted in
  assert.equal(headers['Strict-Transport-Security'], 'max-age=31536000');

  const reportOnly = headers['Content-Security-Policy-Report-Only'];
  assert.ok(reportOnly);
  assert.match(reportOnly, /'wasm-unsafe-eval'/);
  assert.match(reportOnly, /worker-src 'self' blob:/);
  assert.match(reportOnly, /https:\/\/api\.github\.com/);
  assert.match(reportOnly, /https:\/\/objects\.githubusercontent\.com/);
  assert.match(reportOnly, /https:\/\/release-assets\.githubusercontent\.com/);
  assert.match(reportOnly, /frame-ancestors 'self'/);

  // Production enforces frame-ancestors even while full CSP is Report-Only
  assert.equal(headers['Content-Security-Policy'], "frame-ancestors 'self'");
});

test('computeSecurityHeaders enables HSTS includeSubDomains only when opted in and supports CSP enforce mode', () => {
  const headers = computeSecurityHeaders({
    isProd: true,
    isHttps: true,
    hstsIncludeSubdomains: true,
    cspMode: 'enforce',
    frameAncestors: "'none'",
  });

  assert.equal(
    headers['Strict-Transport-Security'],
    'max-age=31536000; includeSubDomains',
  );
  assert.equal(headers['Content-Security-Policy-Report-Only'], undefined);
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(headers['Content-Security-Policy'], /'wasm-unsafe-eval'/);
});

test('computeSecurityHeaders omits HSTS and enforced frame-ancestors on local HTTP dev preview', () => {
  const headers = computeSecurityHeaders({
    isProd: false,
    isHttps: false,
    cspMode: 'report-only',
  });

  assert.equal(headers['Strict-Transport-Security'], undefined);
  assert.equal(headers['Content-Security-Policy'], undefined);
  assert.ok(headers['Content-Security-Policy-Report-Only']);
});
