import { GateBrokenError } from './gate-broken.error';
import type { GateOptions } from './gate-options.type';

/**
 * Gate arguments. An unknown flag is a "could not check" refusal: previously it
 * was read as a path, and a typo (`--stagged`) gave "no files" instead of
 * an explanation. Incompatible modes are a refusal too, not a silent choice of one.
 */
export function parseGateOptions(argv: readonly string[]): GateOptions {
  const paths: string[] = [];
  const flags = new Set<string>();
  const values: Record<string, string> = {};
  const VALUED = ['--since', '--format', '--output'];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    const [name = '', inline] =
      arg.startsWith('--') && arg.includes('=')
        ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]
        : [arg, undefined];
    if (VALUED.includes(name)) {
      const value = inline ?? argv[index + 1];
      if (inline === undefined) {
        index += 1;
      }
      if (value === undefined || value === '' || value.startsWith('-')) {
        throw new GateBrokenError(`${name}: no value`);
      }
      values[name] = value;
    } else if (['--staged', '--full', '--history', '--write-baseline'].includes(arg)) {
      flags.add(arg);
    } else if (arg.startsWith('-')) {
      throw new GateBrokenError(
        `unknown argument ${arg}; available: --staged [--full], --history, --since <commit>, --format text|json|sarif|gitlab, --output <file>, --write-baseline`,
      );
    } else {
      paths.push(arg);
    }
  }
  const staged = flags.has('--staged');
  const history = flags.has('--history') || values['--since'] !== undefined;
  if (staged && paths.length > 0) {
    throw new GateBrokenError('--staged checks the index; paths are not given together with it');
  }
  if (history && (staged || paths.length > 0)) {
    throw new GateBrokenError(
      '--history/--since check the history; --staged and paths are not given together with them',
    );
  }
  if (flags.has('--full') && !staged) {
    throw new GateBrokenError(
      '--full refines --staged (the whole index, not what changed); it is not given without --staged',
    );
  }
  if (flags.has('--write-baseline') && (staged || paths.length > 0 || history)) {
    throw new GateBrokenError(
      '--write-baseline writes the baseline from the working tree files; it is not given with --staged, --history/--since or paths',
    );
  }
  const format = values['--format'] ?? 'text';
  if (format !== 'text' && format !== 'json' && format !== 'sarif' && format !== 'gitlab') {
    throw new GateBrokenError(`--format ${format}: available: text, json, sarif, gitlab`);
  }
  return {
    mode: staged ? 'staged' : history ? 'history' : paths.length > 0 ? 'paths' : 'tree',
    paths,
    full: flags.has('--full'),
    since: values['--since'] ?? null,
    format,
    output: values['--output'] ?? null,
    writeBaseline: flags.has('--write-baseline'),
  };
}
