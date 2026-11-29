import type { ConfigSource } from './config-source';
import { GateBrokenError } from './gate-broken.error';

/** The JSON of a file or a "could not check" refusal with the path, not a stack trace. */
export function readJson(source: ConfigSource, path: string): unknown {
  const text = source.read(path);
  if (text === null) {
    throw new GateBrokenError(`no file ${source.where(path)}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new GateBrokenError(
      `${source.where(path)} does not parse as JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
