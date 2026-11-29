import { scryptSync } from 'node:crypto';

/**
 * A finding fingerprint for the baseline and the reports: from the file, the key and the VALUE,
 * but not from the line number (lines shift with any edit above). A slow
 * hash (scrypt), not SHA-256: the fingerprint sits in CI reports, and brute-forcing a weak
 * password by a fast hash would take seconds. The salt is the path and the key: identical
 * values in different places give different fingerprints.
 */
export function fingerprintOf(file: string, key: string, secret: string): string {
  return scryptSync(secret, `committed-secrets/1\0${file}\0${key}`, 16, { N: 1024, r: 8, p: 1 }).toString(
    'hex',
  );
}
