/** The parsed gate arguments. */
export interface GateOptions {
  /** `tree`: git files in the working tree (CI); `staged`: the index (hook); `paths`: explicit paths; `history`: history blobs. */
  readonly mode: 'tree' | 'staged' | 'paths' | 'history';
  readonly paths: readonly string[];
  /** `--staged --full`: the whole index, not only what changed relative to HEAD. */
  readonly full: boolean;
  /** `--since <commit>`: history from the commit (not including it) to HEAD; `null` means the whole history. */
  readonly since: string | null;
  readonly format: 'text' | 'json' | 'sarif' | 'gitlab';
  /** The machine format report file; `null` means stdout. */
  readonly output: string | null;
  readonly writeBaseline: boolean;
}
