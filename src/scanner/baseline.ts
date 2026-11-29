import type { ConfigSource } from './config-source';
import { GateBrokenError } from './gate-broken.error';
import { readJson } from './read-json';
import type { ReportedFinding } from './reported-finding.type';

/**
 * The baseline is accepted findings as FINGERPRINTS (file, key, fingerprint of the
 * value): the gate is enabled in a repository with history and fails only on
 * NEW findings. There are no values in the file. An entry without a finding is not a refusal (the baseline
 * exists to shrink), but it is mentioned.
 */
export class Baseline {
  public static readonly VERSION = 1;

  /** The entry key: file, finding key, fingerprint. */
  public static keyOf(file: string, key: string, fingerprint: string): string {
    return `${file}\0${key}\0${fingerprint}`;
  }

  /** Baseline entries with a count (identical values under one key are several entries). */
  public static load(source: ConfigSource, path: string): Map<string, number> {
    const document = readJson(source, path);
    const findings = (document as { version?: unknown; findings?: unknown } | null)?.findings;
    if (
      typeof document !== 'object' ||
      document === null ||
      (document as { version?: unknown }).version !== Baseline.VERSION ||
      !Array.isArray(findings)
    ) {
      throw new GateBrokenError(
        `${path}: expected a baseline { "version": ${Baseline.VERSION}, "findings": [...] }`,
      );
    }
    const entries = new Map<string, number>();
    findings.forEach((entry: unknown, index) => {
      const record = entry as { file?: unknown; key?: unknown; fingerprint?: unknown } | null;
      if (
        typeof record?.file !== 'string' ||
        typeof record.key !== 'string' ||
        typeof record.fingerprint !== 'string' ||
        !/^[0-9a-f]{32}$/u.test(record.fingerprint)
      ) {
        throw new GateBrokenError(`${path}: entry #${index} is not { file, key, fingerprint }`);
      }
      const key = Baseline.keyOf(record.file, record.key, record.fingerprint);
      entries.set(key, (entries.get(key) ?? 0) + 1);
    });
    return entries;
  }

  /** The baseline file text: entries are sorted, so a diff of a baseline edit is readable. */
  public static serialize(findings: readonly ReportedFinding[]): string {
    const entries = findings
      .map(({ file, key, fingerprint }) => ({ file, key, fingerprint }))
      .map((entry) => ({ entry, order: Baseline.keyOf(entry.file, entry.key, entry.fingerprint) }))
      .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
      .map(({ entry }) => entry);
    return `${JSON.stringify({ version: Baseline.VERSION, findings: entries }, null, 2)}\n`;
  }
}
