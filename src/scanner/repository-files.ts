/** A sample file: the path relative to the root, the content and the commit (a history scan). */
export interface RepositoryFile {
  readonly path: string;
  readonly data: Buffer;
  readonly commit?: string;
}
