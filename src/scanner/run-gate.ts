import { writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

import { Baseline } from './baseline';
import { ConfigSource } from './config-source';
import { EXIT_CODE } from './exit-code.constant';
import type { Finding } from './finding.type';
import { fingerprintOf } from './fingerprint';
import { loadFixtures } from './fixture-list';
import { GateBrokenError } from './gate-broken.error';
import { GateFiles } from './gate-files';
import { loadConfig } from './load-config';
import { parseGateOptions } from './parse-gate-options';
import { pathSuffix } from './path-suffix';
import { ReportFormats } from './report-formats';
import type { ReportedFinding } from './reported-finding.type';
import { scanText } from './scan-text';
import { BUILT_IN_PLACEHOLDERS } from './secret-rules';
import { textOf } from './text-of';
import { valueText } from './value-text';

/** Where the gate writes: stdout is the summary, stderr the refusals. */
export interface GateOutput {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

/**
 * The gate "there are no literal secrets in committed files". Arguments: without
 * them, the git files in the working tree; `--staged`, what changed in the index
 * (`--full`, the whole index); `--history`/`--since <commit>`, history blobs;
 * paths, only them, without the fixture list. The exit code is `EXIT_CODE`. The secret
 * value is printed NOWHERE: neither in the text nor in the machine formats.
 */
export async function runGate(argv: readonly string[], root: string, output: GateOutput): Promise<number> {
  try {
    return await judge(argv, root, output);
  } catch (error) {
    output.err(
      `REFUSED (the gate could not check): ${error instanceof Error ? error.message : valueText(error)}`,
    );
    return EXIT_CODE.broken;
  }
}

const kindOf = (path: string): string =>
  path.slice(path.lastIndexOf('/') + 1) === '.env.example' ? '.env.example' : pathSuffix(path);

async function judge(argv: readonly string[], root: string, output: GateOutput): Promise<number> {
  const startedAt = new Date();
  const options = parseGateOptions(argv);
  const source = new ConfigSource(root, options.mode === 'staged');
  const config = loadConfig(source);
  const placeholders = new Set([
    ...BUILT_IN_PLACEHOLDERS,
    ...config.extraPlaceholders.map((item) => item.toLowerCase()),
  ]);
  const explicit = options.mode === 'paths';
  const fixtures = explicit ? { entries: [], problems: [] } : loadFixtures(source, config);
  const baseline =
    config.baselinePath !== null && !explicit && !options.writeBaseline
      ? Baseline.load(source, config.baselinePath)
      : null;
  const selection = await GateFiles.select(options, root, config, fixtures.entries);

  const collected: Array<{ shown: string; commit: string | null; finding: Finding }> = [];
  const scanned = new Set<string>();
  let blobs = 0;
  for await (const file of selection.files) {
    const text = textOf(file.data);
    if (text === null) {
      continue;
    }
    const inside = isAbsolute(file.path) ? relative(root, file.path) : file.path;
    const shown =
      isAbsolute(file.path) && (inside.startsWith('..') || isAbsolute(inside)) ? file.path : inside;
    scanned.add(shown);
    blobs += 1;
    for (const finding of scanText(shown, text, placeholders)) {
      collected.push({ shown, commit: file.commit ?? null, finding });
    }
  }

  // "Zero violations" is indistinguishable from "no files found".
  if (options.mode === 'history') {
    if (selection.commits === 0) {
      throw new GateBrokenError(
        `the history range has no commits${options.since === null ? '' : ` after ${options.since}`}: the sample degenerated.`,
      );
    }
  } else if (!explicit) {
    const population = selection.population ?? [...scanned];
    const kinds = new Set(population.map(kindOf));
    const missingKinds = config.requiredKinds.filter((kind) => !kinds.has(kind));
    if (population.length < config.minFiles || missingKinds.length > 0) {
      throw new GateBrokenError(
        `the gate looked at ${population.length} ${selection.partial ? 'index entries' : 'text files'} (at least ${config.minFiles} needed), missing classes: ` +
          `${missingKinds.join(', ') || '—'}: the sample degenerated.`,
      );
    }
  }

  // The fixture list: an entry exempts `count` findings of each key, in line order.
  const allowed = new Map<string, number>();
  for (const { file, keys, count } of fixtures.entries) {
    for (const key of keys) {
      const pair = `${file}\0${key}`;
      allowed.set(pair, (allowed.get(pair) ?? 0) + count);
    }
  }
  const freed = new Map<string, number>();
  const remaining: typeof collected = [];
  for (const item of collected) {
    const pair = `${item.shown}\0${item.finding.key}`;
    const limit = allowed.get(pair) ?? 0;
    // In history a file occurs as many blobs: an entry exempts the file key entirely.
    if (limit > 0 && (options.mode === 'history' || (freed.get(pair) ?? 0) < limit)) {
      freed.set(pair, (freed.get(pair) ?? 0) + 1);
    } else {
      remaining.push(item);
    }
  }
  const problems = [...fixtures.problems];
  if (options.mode !== 'history') {
    for (const [pair, limit] of [...allowed].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const used = freed.get(pair) ?? 0;
      if (used < limit) {
        const [file, key] = pair.split('\0');
        problems.push(
          used === 0
            ? `  ${file} · ${key}: the file has no such finding; the entry is stale`
            : `  ${file} · ${key}: ${used} finding(s), the entry exempts ${limit}; the entry is stale`,
        );
      }
    }
  }

  const needFingerprints = baseline !== null || options.writeBaseline || options.format !== 'text';
  const reported: ReportedFinding[] = remaining.map(({ shown, commit, finding }) => ({
    file: shown,
    line: finding.line,
    commit,
    key: finding.key,
    rule: finding.rule,
    description: finding.description,
    fingerprint: needFingerprints ? fingerprintOf(shown, finding.key, finding.secret()) : '',
  }));
  const reports = remaining.map(({ commit, finding }) =>
    commit === null ? finding.report : `${finding.report} (commit ${commit.slice(0, 12)})`,
  );

  if (options.writeBaseline) {
    const path = config.baselinePath;
    if (path === null) {
      throw new GateBrokenError('--write-baseline: committed-secrets.json has no baselinePath');
    }
    writeFileSync(join(root, path), Baseline.serialize(reported));
    output.out(
      `Baseline written: ${path}, ${reported.length} entries. It holds no values, only fingerprints.`,
    );
    return EXIT_CODE.clean;
  }

  // The baseline: accepted findings (by fingerprint) are not a refusal.
  let accepted = 0;
  const fresh: ReportedFinding[] = [];
  const freshReports: string[] = [];
  const left = new Map(baseline ?? []);
  reported.forEach((finding, index) => {
    const key = Baseline.keyOf(finding.file, finding.key, finding.fingerprint);
    const count = left.get(key) ?? 0;
    if (count > 0) {
      left.set(key, count - 1);
      accepted += 1;
    } else {
      fresh.push(finding);
      freshReports.push(reports[index] as string);
    }
  });
  const staleBaseline = [...left.values()].reduce((sum, count) => sum + count, 0);

  const machine = options.format !== 'text';
  if (machine) {
    const document = ReportFormats.render(options.format as 'json' | 'sarif' | 'gitlab', {
      findings: fresh,
      version: ReportFormats.version(),
      head: selection.head,
      startedAt,
      finishedAt: new Date(),
    });
    if (options.output === null) {
      output.out(document.trimEnd());
    } else {
      writeFileSync(isAbsolute(options.output) ? options.output : join(root, options.output), document);
    }
  }
  // The summary goes to stderr when stdout is taken by a machine format document.
  const summary = machine && options.output === null ? output.err : output.out;

  if (problems.length > 0) {
    output.err(`REFUSED: fixture list ${config.fixturesPath}:`);
    output.err(problems.join('\n'));
    return EXIT_CODE.findings;
  }
  if (fresh.length > 0) {
    output.err('REFUSED: literal secrets in committed files.');
    output.err('A value that reached git is compromised: rotate it, and in the file');
    output.err('leave a substitution (an environment variable, a secret store).');
    output.err(freshReports.join('\n'));
    return EXIT_CODE.findings;
  }
  const what =
    options.mode === 'history'
      ? `commits looked at: ${selection.commits ?? 0}, blobs: ${blobs}`
      : selection.partial
        ? `files in the index: ${selection.population?.length ?? 0}, changed ones checked: ${scanned.size}`
        : `text files looked at: ${scanned.size}`;
  const baselineNote =
    baseline === null
      ? ''
      : `, by baseline: ${accepted}${
          staleBaseline > 0 && !selection.partial
            ? ` (entries without a finding: ${staleBaseline}; the baseline can be refreshed: --write-baseline)`
            : ''
        }`;
  summary(
    `No literal secrets, ${what}, fixtures by the list: ${[...freed.values()].reduce((a, b) => a + b, 0)}${baselineNote}`,
  );
  return EXIT_CODE.clean;
}
