import { createHash } from 'node:crypto';

// Fixed namespace for deterministic document ids. Changing this re-keys every
// CMO id, so treat it as part of the published API contract.
export const CMO_ID_NAMESPACE = '3f1f6a9e-8b6d-4c70-9f19-2a7b5d0c8e11';

function uuidBytes(uuid) {
  const hex = String(uuid).replaceAll('-', '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new TypeError(`Invalid UUID namespace: ${uuid}`);
  }
  return Buffer.from(hex, 'hex');
}

// RFC 4122 version 5 (SHA-1, name-based) UUID. Same shape as the ids juris.ph
// exposes for its records.
export function uuidV5(name, namespace = CMO_ID_NAMESPACE) {
  const digest = createHash('sha1')
    .update(uuidBytes(namespace))
    .update(String(name), 'utf8')
    .digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function cmoIdFor(sourceUrl) {
  return uuidV5(`ched-cmo:${sourceUrl}`);
}
