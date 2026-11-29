/** A file class: which forms to look for in it. */
export interface FileKind {
  /** An unquoted value is a secret (.env, YAML, shell, Dockerfile…). */
  readonly config: boolean;
  readonly markdown: boolean;
  /** YAML structure: `|` blocks, lists, `name`/`value`, `encryptedData`. */
  readonly yaml: boolean;
  /** A directive and a value separated by a space (`requirepass …` in redis.conf). */
  readonly directives: boolean;
  /** `.netrc`: `machine … login … password …`. */
  readonly netrc: boolean;
  /** `.pgpass`: `host:port:database:user:password`. */
  readonly pgpass: boolean;
}
