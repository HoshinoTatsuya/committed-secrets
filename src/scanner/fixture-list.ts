import type { ConfigSource } from './config-source';
import type { FixtureEntry } from './fixture-entry.type';
import { GateBrokenError } from './gate-broken.error';
import type { GateConfig } from './gate-config.type';
import { readJson } from './read-json';

/** A fixture list entry reason shorter than this is not a reason. */
export const MIN_REASON_LENGTH = 40;

/**
 * A delivery file and service code: a secret in them is a production secret, the fixture list
 * does not exempt them. Service code is under `serviceCodeRoot`, except specs and
 * test harnesses (`testCodePatterns`, by default `spec\.ts$` and `/testing/`).
 */
export function isDeliveryFile(path: string, config: GateConfig): boolean {
  // Python `re.match`: a match from the start of the string, not anywhere.
  const delivery = new RegExp(config.deliveryPattern, 'y');
  if (delivery.test(path)) {
    return true;
  }
  return (
    path.startsWith(config.serviceCodeRoot) &&
    !config.testCodePatterns.some((pattern) => new RegExp(pattern, 'u').test(path))
  );
}

/**
 * List entries and violations of the list itself. An entry exempts `count`
 * findings of each of its keys (one by default): since 0.5.0 an entry is about
 * SPECIFIC findings, and a second secret under the same key in the same file is
 * a finding again, not "already allowed".
 */
export function loadFixtures(
  source: ConfigSource,
  config: GateConfig,
): { entries: FixtureEntry[]; problems: string[] } {
  const list = readJson(source, config.fixturesPath);
  if (!Array.isArray(list)) {
    throw new GateBrokenError(`${config.fixturesPath}: expected a list of entries`);
  }
  const entries: FixtureEntry[] = [];
  const problems: string[] = [];
  list.forEach((entry: unknown, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      problems.push(`  #${index}: the entry is not an object`);
      return;
    }
    const record = entry as { file?: unknown; keys?: unknown; reason?: unknown; count?: unknown };
    if (typeof record.file !== 'string' || record.file === '') {
      problems.push(`  #${index}: file is not a non-empty string`);
      return;
    }
    const { file } = record;
    const keys = Array.isArray(record.keys) ? (record.keys as unknown[]) : [];
    const reason = typeof record.reason === 'string' ? record.reason : '';
    if (isDeliveryFile(file, config)) {
      problems.push(
        `  #${index} ${file}: a delivery file or service code; the fixture list does not exempt it`,
      );
    }
    if (keys.length === 0) {
      problems.push(`  #${index} ${file}: an empty list of keys`);
    } else if (!keys.every((key) => typeof key === 'string' && key !== '')) {
      problems.push(`  #${index} ${file}: a key is not a non-empty string`);
    }
    if ([...reason.trim()].length < MIN_REASON_LENGTH) {
      problems.push(`  #${index} ${file}: the reason is shorter than ${MIN_REASON_LENGTH} characters`);
    }
    const count = record.count ?? 1;
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
      problems.push(`  #${index} ${file}: count must be an integer from 1, not ${JSON.stringify(count)}`);
    }
    entries.push({
      file,
      keys: keys.map(String),
      count: typeof count === 'number' && count >= 1 ? count : 1,
    });
  });
  return { entries, problems };
}
