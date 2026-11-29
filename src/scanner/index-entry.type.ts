/** A git index or tree entry with content: mode, blob, path. */
export interface IndexEntry {
  readonly mode: string;
  readonly sha: string;
  readonly path: string;
}
