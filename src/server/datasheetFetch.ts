// SPDX-License-Identifier: Apache-2.0
// Free, SSRF-hardened datasheet fetcher & PDF/HTML/text extractor (zero paid API keys).
// Blocks loopback, private, link-local, and cloud-metadata addresses before connecting.

import dns from 'dns/promises';
import net from 'net';
import zlib from 'zlib';
import {stripHtmlToPlainText} from '../utils/datasheetParser';

const MAX_FETCH_BYTES = 2 * 1024 * 1024; // 2 MB cap for free datasheet parsing

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // unspecified / private / loopback
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isBlockedIpv4(ip);
  const low = ip.toLowerCase();
  if (low === '::1' || low === '::' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:')) {
    return true;
  }
  const v4Mapped = low.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Mapped) return isBlockedIpv4(v4Mapped[1]);
  return false;
}

export async function validateSafePublicUrl(rawUrl: string): Promise<{ok: true; url: URL} | {ok: false; error: string}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {ok: false, error: 'Enter a valid https:// datasheet URL.'};
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {ok: false, error: 'Only http:// and https:// datasheet links are allowed.'};
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return {ok: false, error: 'Private or local addresses cannot be fetched.'};
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      return {ok: false, error: 'Private or loopback IP addresses cannot be fetched.'};
    }
    return {ok: true, url: parsed};
  }
  try {
    const records = await dns.lookup(host, {all: true});
    if (records.length === 0) return {ok: false, error: 'Could not resolve datasheet hostname.'};
    if (records.some((r) => isBlockedIp(r.address))) {
      return {ok: false, error: 'Target hostname resolves to a private network address.'};
    }
    return {ok: true, url: parsed};
  } catch {
    return {ok: false, error: 'Could not resolve datasheet hostname.'};
  }
}

/**
 * Best-effort zero-dependency PDF text extractor using Node built-in zlib (FlateDecode streams).
 * Handles most text-based manufacturer datasheets cleanly; scanned image PDFs will yield empty text.
 */
export function extractTextFromPdfBuffer(buf: Buffer): string {
  const chunks: string[] = [];
  const raw = buf.toString('latin1');
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;

  while ((match = streamRe.exec(raw)) !== null && streamCount < 160 && chunks.join('\n').length < 180_000) {
    streamCount += 1;
    const rawSlice = Buffer.from(match[1], 'latin1');
    let decoded: string | null = null;
    try {
      decoded = zlib.inflateSync(rawSlice).toString('latin1');
    } catch {
      try {
        decoded = zlib.inflateRawSync(rawSlice).toString('latin1');
      } catch {
        // Fallback: uncompressed text stream
        if (/\bBT\b/.test(match[1]) && /\((?:\\.|[^\\()])+\)/.test(match[1])) {
          decoded = match[1];
        }
      }
    }
    if (!decoded) continue;

    // Extract literal strings from PDF text operators: (text) Tj and [(a) -10 (b)] TJ
    const literalRe = /\(((?:\\.|[^\\()])+)\)/g;
    const words: string[] = [];
    let lm: RegExpExecArray | null;
    while ((lm = literalRe.exec(decoded)) !== null) {
      const cleaned = lm[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, ' ')
        .replace(/\\t/g, ' ')
        .replace(/\\([()\\])/g, '$1')
        .replace(/[^\x20-\x7e\n]/g, ' ');
      if (cleaned.trim()) words.push(cleaned);
    }
    if (words.length > 0) chunks.push(words.join(' '));
  }

  return chunks
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function fetchAndExtractDatasheetText(
  rawUrl: string,
): Promise<{ok: true; text: string; contentType: string; bytes: number} | {ok: false; error: string}> {
  const checked = await validateSafePublicUrl(rawUrl);
  if (!checked.ok) return checked;

  try {
    const res = await fetch(checked.url.toString(), {
      redirect: 'manual',
      headers: {
        'User-Agent': 'ESPHub-Datasheet-Parser/1.0',
        Accept: 'application/pdf,text/plain,text/markdown,text/html,text/csv,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return {ok: false, error: 'Datasheet URL redirected without a location.'};
      const nextUrl = new URL(loc, checked.url).toString();
      const recheck = await validateSafePublicUrl(nextUrl);
      if (!recheck.ok) return recheck;
      const res2 = await fetch(recheck.url.toString(), {
        redirect: 'error',
        headers: {'User-Agent': 'ESPHub-Datasheet-Parser/1.0'},
        signal: AbortSignal.timeout(8000),
      });
      if (!res2.ok) return {ok: false, error: `Upstream returned HTTP ${res2.status}.`};
      return readResponseBody(res2);
    }

    if (!res.ok) {
      return {ok: false, error: `Datasheet server returned HTTP ${res.status}.`};
    }

    return readResponseBody(res);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not download datasheet URL.',
    };
  }
}

async function readResponseBody(
  res: Response,
): Promise<{ok: true; text: string; contentType: string; bytes: number} | {ok: false; error: string}> {
  const declaredLen = Number(res.headers.get('content-length') || 0);
  if (declaredLen > MAX_FETCH_BYTES) {
    return {ok: false, error: 'Datasheet exceeds 2 MB free auto-fetch cap. Copy-paste the pinout table instead.'};
  }

  const reader = res.body?.getReader();
  if (!reader) return {ok: false, error: 'Empty response body.'};

  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_FETCH_BYTES) {
        await reader.cancel();
        return {ok: false, error: 'Datasheet exceeds 2 MB free auto-fetch cap. Copy-paste the pinout table instead.'};
      }
      parts.push(value);
    }
  }

  const buf = Buffer.concat(parts);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isPdf = contentType.includes('pdf') || buf.subarray(0, 4).toString('ascii') === '%PDF';

  if (isPdf) {
    const text = extractTextFromPdfBuffer(buf);
    if (!text) {
      return {
        ok: false,
        error: 'This PDF looks scanned or compressed without selectable text. Copy-paste the pinout table directly.',
      };
    }
    return {ok: true, text, contentType: 'application/pdf', bytes: buf.byteLength};
  }

  const str = buf.toString('utf8');
  const text = contentType.includes('html') || /^\s*<!doctype html|<html/i.test(str)
    ? stripHtmlToPlainText(str)
    : str;

  return {ok: true, text: text.slice(0, 180_000), contentType: contentType || 'text/plain', bytes: buf.byteLength};
}
