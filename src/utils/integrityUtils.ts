export const MAX_FIRMWARE_BYTES = 32 * 1024 * 1024; // 32 MB safety limit
export const MAX_CHECKSUM_FILE_BYTES = 64 * 1024; // 64 KB cap for SHA256SUMS files

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

export type IntegrityStatus =
  | 'verified'
  | 'mismatch'
  | 'missing_expected'
  | 'invalid_expected'
  | 'too_large'
  | 'empty';

export interface IntegrityVerificationResult {
  ok: boolean; // true only when flashing is allowed to proceed (verified or missing_expected with explicit opt-in)
  verified: boolean; // true strictly when actual SHA-256 matches trusted expected SHA-256
  status: IntegrityStatus;
  actualSha256: string | null;
  expectedSha256: string | null;
  bytesLength: number;
  message: string;
  publisherAuthenticated: boolean;
}

/**
 * Normalizes a SHA-256 digest string (accepting optional "sha256:" prefix from GitHub API).
 * Returns lowercase 64-char hex string or null if malformed.
 */
export function normalizeSha256(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^sha256:/i, '').trim();
  if (!SHA256_HEX_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Computes lowercase hex SHA-256 digest from raw firmware bytes using Web Crypto API
 * (works identically in modern browsers and Node.js 20+).
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const view =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes
      : bytes.slice();
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  const out = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < out.length; i++) {
    hex += out[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Parses standard SHA256SUMS / sha256sum output or single "<hash>  <filename>" lines
 * into a filename -> lowercase sha256 map.
 */
export function parseChecksumsFile(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!text || typeof text !== 'string') return map;
  const lines = text.slice(0, MAX_CHECKSUM_FILE_BYTES).split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    // Standard format: "<64-hex>  <filename>" or "<64-hex> *<filename>"
    const std = trimmed.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (std) {
      const digest = std[1].toLowerCase();
      const rawName = std[2].trim().replace(/^.*\//, '');
      if (rawName) map[rawName.toLowerCase()] = digest;
      continue;
    }
    // BSD format: "SHA256 (<filename>) = <64-hex>"
    const bsd = trimmed.match(/^SHA256\s*\(([^)]+)\)\s*=\s*([a-fA-F0-9]{64})$/i);
    if (bsd) {
      const rawName = bsd[1].trim().replace(/^.*\//, '');
      if (rawName) map[rawName.toLowerCase()] = bsd[2].toLowerCase();
    }
  }
  return map;
}

/**
 * Extracts a bare SHA-256 hex digest from a single-asset ".sha256" checksum file.
 */
export function parseSingleAssetChecksum(text: string, assetName?: string): string | null {
  const parsed = parseChecksumsFile(text);
  if (assetName) {
    const match = parsed[assetName.toLowerCase()];
    if (match) return match;
  }
  const values = Object.values(parsed);
  if (values.length === 1) return values[0];
  const bare = text.trim().split(/\s+/)[0];
  return normalizeSha256(bare);
}

/**
 * Verifies actual downloaded firmware bytes against expected trusted SHA-256 metadata.
 * Clearly distinguishes checksum integrity verification from cryptographic publisher authentication.
 */
export async function verifyFirmwareIntegrity(options: {
  bytes: Uint8Array;
  expectedSha256?: string | null;
  maxBytes?: number;
  allowUnverified?: boolean;
}): Promise<IntegrityVerificationResult> {
  const maxBytes = options.maxBytes ?? MAX_FIRMWARE_BYTES;
  const bytes = options.bytes;
  if (!bytes || bytes.byteLength === 0) {
    return {
      ok: false,
      verified: false,
      status: 'empty',
      actualSha256: null,
      expectedSha256: normalizeSha256(options.expectedSha256),
      bytesLength: 0,
      message: 'Firmware download is empty. Flashing blocked.',
      publisherAuthenticated: false,
    };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      verified: false,
      status: 'too_large',
      actualSha256: null,
      expectedSha256: normalizeSha256(options.expectedSha256),
      bytesLength: bytes.byteLength,
      message: `Firmware exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB safety limit. Flashing blocked.`,
      publisherAuthenticated: false,
    };
  }

  const actualSha256 = await computeSha256Hex(bytes);
  const rawExpected = options.expectedSha256;
  const hasRawExpected = typeof rawExpected === 'string' && rawExpected.trim().length > 0;

  if (hasRawExpected) {
    const normalizedExpected = normalizeSha256(rawExpected);
    if (!normalizedExpected) {
      return {
        ok: false,
        verified: false,
        status: 'invalid_expected',
        actualSha256,
        expectedSha256: null,
        bytesLength: bytes.byteLength,
        message: 'Release metadata contains an invalid SHA-256 checksum format. Flashing blocked.',
        publisherAuthenticated: false,
      };
    }
    if (actualSha256 !== normalizedExpected) {
      return {
        ok: false,
        verified: false,
        status: 'mismatch',
        actualSha256,
        expectedSha256: normalizedExpected,
        bytesLength: bytes.byteLength,
        message: `SHA-256 mismatch! Expected ${normalizedExpected.slice(0, 12)}…, got ${actualSha256.slice(0, 12)}…. Flashing blocked.`,
        publisherAuthenticated: false,
      };
    }
    return {
      ok: true,
      verified: true,
      status: 'verified',
      actualSha256,
      expectedSha256: normalizedExpected,
      bytesLength: bytes.byteLength,
      message: `SHA-256 integrity verified (${actualSha256.slice(0, 12)}…). Note: checksum verification confirms byte integrity, not cryptographic publisher identity.`,
      publisherAuthenticated: false,
    };
  }

  return {
    ok: Boolean(options.allowUnverified),
    verified: false,
    status: 'missing_expected',
    actualSha256,
    expectedSha256: null,
    bytesLength: bytes.byteLength,
    message: `No SHA-256 checksum found in release metadata. Computed digest: ${actualSha256.slice(0, 12)}…. Integrity and publisher identity are unverified.`,
    publisherAuthenticated: false,
  };
}

/**
 * Reads a ReadableStream while strictly enforcing a byte limit on actual received chunks,
 * never trusting Content-Length alone. Cancels immediately if limit is exceeded.
 */
export async function readStreamWithSizeLimit(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  expectedContentLength?: number | null,
): Promise<{ok: true; bytes: Uint8Array} | {ok: false; code: 'too_large' | 'incomplete' | 'empty' | 'stream_error'; error: string}> {
  if (!stream) {
    return {ok: false, code: 'empty', error: 'Response body is empty.'};
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel('size limit exceeded');
        } catch {
          // ignore cancel errors
        }
        return {
          ok: false,
          code: 'too_large',
          error: `Download exceeded ${Math.round(maxBytes / (1024 * 1024))} MB safety limit while streaming.`,
        };
      }
      chunks.push(value);
    }
  } catch (err) {
    return {
      ok: false,
      code: 'stream_error',
      error: err instanceof Error ? `Download stream interrupted: ${err.message}` : 'Download stream failed.',
    };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  if (total === 0) {
    return {ok: false, code: 'empty', error: 'Downloaded firmware file is empty.'};
  }
  if (
    typeof expectedContentLength === 'number' &&
    Number.isFinite(expectedContentLength) &&
    expectedContentLength > 0 &&
    total !== expectedContentLength
  ) {
    return {
      ok: false,
      code: 'incomplete',
      error: `Incomplete download: received ${total} bytes, expected ${expectedContentLength} bytes.`,
    };
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return {ok: true, bytes: out};
}

export interface SignedFirmwareManifest {
  schema: 'esphub-signed-manifest/v1';
  repo: string;
  tag: string;
  assetName: string;
  sha256: string;
  size: number;
  publisherPublicKeyHex: string; // raw 32-byte Ed25519 public key in hex
  signatureHex: string; // 64-byte Ed25519 signature in hex
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim();
  if (!/^[a-f0-9]+$/i.test(clean) || clean.length % 2 !== 0) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function canonicalManifestMessage(manifest: Omit<SignedFirmwareManifest, 'signatureHex'>): string {
  return [
    manifest.schema,
    manifest.repo.toLowerCase(),
    manifest.tag,
    manifest.assetName,
    manifest.sha256.toLowerCase(),
    String(manifest.size),
    manifest.publisherPublicKeyHex.toLowerCase(),
  ].join('\n');
}

/**
 * Verifies an optional Ed25519-signed firmware manifest using Web Crypto.
 * Returns verified=true only when signature matches the canonical manifest payload AND
 * the pinned/expected public key matches (if supplied).
 */
export async function verifySignedFirmwareManifest(
  manifest: SignedFirmwareManifest,
  options?: {trustedPublicKeyHex?: string},
): Promise<{ok: boolean; error?: string}> {
  if (!manifest || manifest.schema !== 'esphub-signed-manifest/v1') {
    return {ok: false, error: 'Unsupported signed manifest schema.'};
  }
  const digest = normalizeSha256(manifest.sha256);
  if (!digest) return {ok: false, error: 'Manifest SHA-256 digest is invalid.'};

  const pubKeyBytes = hexToBytes(manifest.publisherPublicKeyHex);
  const sigBytes = hexToBytes(manifest.signatureHex);
  if (!pubKeyBytes || pubKeyBytes.byteLength !== 32) {
    return {ok: false, error: 'Invalid Ed25519 public key length (expected 32 bytes).'};
  }
  if (!sigBytes || sigBytes.byteLength !== 64) {
    return {ok: false, error: 'Invalid Ed25519 signature length (expected 64 bytes).'};
  }
  if (
    options?.trustedPublicKeyHex &&
    manifest.publisherPublicKeyHex.trim().toLowerCase() !==
      options.trustedPublicKeyHex.trim().toLowerCase()
  ) {
    return {ok: false, error: 'Manifest signing key does not match the trusted publisher key.'};
  }

  try {
    const keyCopy = new Uint8Array(pubKeyBytes.byteLength);
    keyCopy.set(pubKeyBytes);
    const sigCopy = new Uint8Array(sigBytes.byteLength);
    sigCopy.set(sigBytes);
    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      keyCopy.buffer,
      {name: 'Ed25519'},
      false,
      ['verify'],
    );
    const msg = new TextEncoder().encode(
      canonicalManifestMessage({...manifest, sha256: digest}),
    );
    const valid = await globalThis.crypto.subtle.verify(
      {name: 'Ed25519'},
      key,
      sigCopy.buffer,
      msg.buffer,
    );
    return valid ? {ok: true} : {ok: false, error: 'Manifest signature verification failed.'};
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Ed25519 verification error: ${err.message}` : 'Ed25519 verification unavailable.',
    };
  }
}
