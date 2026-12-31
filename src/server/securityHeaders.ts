import type {Request, Response, NextFunction} from 'express';

export interface SecurityHeadersOptions {
  isProd: boolean;
  isHttps: boolean;
  hstsIncludeSubdomains?: boolean;
  cspMode?: 'report-only' | 'enforce';
  frameAncestors?: string;
}

/**
 * Builds ESPHub's CSP tailored to actual application dependencies:
 * - WebAssembly & Web Workers for the in-browser ESP32 emulator
 * - Self-hosted fonts & static assets
 * - GitHub API / release hosts for metadata and binary verification
 * - Web Serial & WebUSB allowed via Permissions-Policy
 */
export function buildCspDirectives(options: {frameAncestors: string; enforce: boolean}): string {
  const scriptSrc = options.enforce
    ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'"
    : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'";
  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.github.com https://github.com https://objects.githubusercontent.com https://release-assets.githubusercontent.com https://raw.githubusercontent.com",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${options.frameAncestors}`,
  ];
  return directives.join('; ');
}

export function computeSecurityHeaders(options: SecurityHeadersOptions): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Explicitly allow Web Serial and WebUSB for browser-based ESP32 flashing.
    'Permissions-Policy':
      'serial=(self), usb=(self), camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()',
  };

  if (options.isProd || options.isHttps) {
    headers['Strict-Transport-Security'] = options.hstsIncludeSubdomains
      ? 'max-age=31536000; includeSubDomains'
      : 'max-age=31536000';
  }

  const cspMode = options.cspMode ?? 'report-only';
  const frameAncestors = options.frameAncestors?.trim() || "'self'";
  const policy = buildCspDirectives({
    frameAncestors,
    enforce: cspMode === 'enforce',
  });

  if (cspMode === 'enforce') {
    headers['Content-Security-Policy'] = policy;
  } else {
    headers['Content-Security-Policy-Report-Only'] = policy;
    // Enforce frame-ancestors in production even while full CSP runs in Report-Only.
    // Skipped in dev preview so embedded studio iframes keep rendering.
    if (options.isProd) {
      headers['Content-Security-Policy'] = `frame-ancestors ${frameAncestors}`;
    }
  }

  return headers;
}

export function securityHeadersMiddleware(config?: {
  isProd?: boolean;
  hstsIncludeSubdomains?: boolean;
  cspMode?: 'report-only' | 'enforce';
  frameAncestors?: string;
}) {
  const isProd = config?.isProd ?? process.env.NODE_ENV === 'production';
  const hstsIncludeSubdomains =
    config?.hstsIncludeSubdomains ??
    process.env.HSTS_INCLUDE_SUBDOMAINS === 'true';
  const rawCspMode = (config?.cspMode ?? process.env.CSP_MODE ?? 'report-only')
    .trim()
    .toLowerCase();
  const cspMode: 'report-only' | 'enforce' =
    rawCspMode === 'enforce' ? 'enforce' : 'report-only';
  const frameAncestors =
    (config?.frameAncestors ?? process.env.CSP_FRAME_ANCESTORS ?? '').trim() || "'self'";

  return (req: Request, res: Response, next: NextFunction): void => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    const isHttps = req.secure || forwardedProto.split(',')[0].trim() === 'https';
    const headers = computeSecurityHeaders({
      isProd,
      isHttps,
      hstsIncludeSubdomains,
      cspMode,
      frameAncestors,
    });
    for (const [name, value] of Object.entries(headers)) {
      res.setHeader(name, value);
    }
    next();
  };
}
