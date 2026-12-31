import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalManifestMessage,
  computeSha256Hex,
  normalizeSha256,
  parseChecksumsFile,
  parseSingleAssetChecksum,
  readStreamWithSizeLimit,
  verifyFirmwareIntegrity,
  verifySignedFirmwareManifest,
  type SignedFirmwareManifest,
} from './integrityUtils';

function toStream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

test('normalizeSha256 accepts bare and sha256:-prefixed digests and rejects invalid formats', () => {
  const valid = 'A'.repeat(64);
  assert.equal(normalizeSha256(valid), 'a'.repeat(64));
  assert.equal(normalizeSha256(`sha256:${valid}`), 'a'.repeat(64));
  assert.equal(normalizeSha256('abc123'), null);
  assert.equal(normalizeSha256('g'.repeat(64)), null);
  assert.equal(normalizeSha256(null), null);
});

test('parseChecksumsFile and parseSingleAssetChecksum support GNU and BSD formats', () => {
  const h1 = '1'.repeat(64);
  const h2 = '2'.repeat(64);
  const text = [
    '# release checksums',
    `${h1}  dist/firmware-esp32.bin`,
    `SHA256 (firmware-s3.bin) = ${h2}`,
  ].join('\n');

  const map = parseChecksumsFile(text);
  assert.equal(map['firmware-esp32.bin'], h1);
  assert.equal(map['firmware-s3.bin'], h2);

  assert.equal(parseSingleAssetChecksum(`${h1}  firmware-esp32.bin\n`, 'firmware-esp32.bin'), h1);
  assert.equal(parseSingleAssetChecksum(`${h2}\n`), h2);
});

test('verifyFirmwareIntegrity passes matching SHA-256 and blocks mismatches, invalid, and empty payloads', async () => {
  const firmware = new TextEncoder().encode('ESP32-BINARY-CONTENT-OK');
  const expected = await computeSha256Hex(firmware);

  const okRes = await verifyFirmwareIntegrity({bytes: firmware, expectedSha256: `sha256:${expected}`});
  assert.equal(okRes.ok, true);
  assert.equal(okRes.verified, true);
  assert.equal(okRes.status, 'verified');
  assert.equal(okRes.publisherAuthenticated, false);
  assert.match(okRes.message, /not cryptographic publisher identity/i);

  // Tampered byte must block flashing
  const tampered = new Uint8Array(firmware);
  tampered[0] ^= 0xff;
  const badRes = await verifyFirmwareIntegrity({bytes: tampered, expectedSha256: expected});
  assert.equal(badRes.ok, false);
  assert.equal(badRes.verified, false);
  assert.equal(badRes.status, 'mismatch');
  assert.match(badRes.message, /blocked/i);

  // Invalid expected checksum format blocks flashing
  const invalidRes = await verifyFirmwareIntegrity({bytes: firmware, expectedSha256: 'not-a-hash'});
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.status, 'invalid_expected');

  // Missing expected checksum clearly reports unverified status
  const missingBlocked = await verifyFirmwareIntegrity({bytes: firmware, expectedSha256: null});
  assert.equal(missingBlocked.ok, false);
  assert.equal(missingBlocked.verified, false);
  assert.equal(missingBlocked.status, 'missing_expected');
  assert.match(missingBlocked.message, /unverified/i);

  const missingAllowed = await verifyFirmwareIntegrity({
    bytes: firmware,
    expectedSha256: null,
    allowUnverified: true,
  });
  assert.equal(missingAllowed.ok, true);
  assert.equal(missingAllowed.verified, false);
  assert.equal(missingAllowed.status, 'missing_expected');

  // Empty payload blocks flashing
  const emptyRes = await verifyFirmwareIntegrity({bytes: new Uint8Array(0), expectedSha256: expected});
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.status, 'empty');
});

test('readStreamWithSizeLimit enforces byte limits while streaming and rejects incomplete downloads', async () => {
  const ok = await readStreamWithSizeLimit(
    toStream([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]),
    10,
    5,
  );
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(Array.from(ok.bytes), [1, 2, 3, 4, 5]);

  // Exceeds limit even when declared Content-Length lies (smaller)
  const overflow = await readStreamWithSizeLimit(
    toStream([new Uint8Array(6), new Uint8Array(6)]),
    10,
    4,
  );
  assert.equal(overflow.ok, false);
  if (!overflow.ok) assert.equal(overflow.code, 'too_large');

  // Incomplete download shorter than declared Content-Length
  const truncated = await readStreamWithSizeLimit(
    toStream([new Uint8Array([1, 2, 3])]),
    10,
    8,
  );
  assert.equal(truncated.ok, false);
  if (!truncated.ok) assert.equal(truncated.code, 'incomplete');

  // Empty stream
  const empty = await readStreamWithSizeLimit(toStream([]), 10, null);
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, 'empty');
});

test('verifySignedFirmwareManifest verifies valid Ed25519 signatures and rejects tampering or wrong keys', async () => {
  const pair = (await globalThis.crypto.subtle.generateKey(
    {name: 'Ed25519'},
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const rawPub = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', pair.publicKey));
  const pubHex = Array.from(rawPub, (b) => b.toString(16).padStart(2, '0')).join('');

  const otherPair = (await globalThis.crypto.subtle.generateKey(
    {name: 'Ed25519'},
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const otherPub = new Uint8Array(
    await globalThis.crypto.subtle.exportKey('raw', otherPair.publicKey),
  );
  const otherPubHex = Array.from(otherPub, (b) => b.toString(16).padStart(2, '0')).join('');

  const base: Omit<SignedFirmwareManifest, 'signatureHex'> = {
    schema: 'esphub-signed-manifest/v1',
    repo: 'acme/esp-sensor',
    tag: 'v1.2.3',
    assetName: 'firmware.bin',
    sha256: await computeSha256Hex(new TextEncoder().encode('signed-firmware')),
    size: 15,
    publisherPublicKeyHex: pubHex,
  };
  const msg = new TextEncoder().encode(canonicalManifestMessage(base));
  const sigBuf = await globalThis.crypto.subtle.sign({name: 'Ed25519'}, pair.privateKey, msg);
  const sigHex = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');

  const manifest: SignedFirmwareManifest = {...base, signatureHex: sigHex};

  assert.deepEqual(await verifySignedFirmwareManifest(manifest, {trustedPublicKeyHex: pubHex}), {
    ok: true,
  });

  const tampered = await verifySignedFirmwareManifest(
    {...manifest, sha256: 'f'.repeat(64)},
    {trustedPublicKeyHex: pubHex},
  );
  assert.equal(tampered.ok, false);

  const wrongKey = await verifySignedFirmwareManifest(manifest, {
    trustedPublicKeyHex: otherPubHex,
  });
  assert.equal(wrongKey.ok, false);
});
