/** A finding in a file text, without the value in the report. */
export interface Finding {
  /** The key of the fixture list and the baseline: the key name, a command flag, `PEM`, `token <kind>`. */
  readonly key: string;
  /** The rule (`RULE_CATALOG`): the identifier for SARIF and GitLab. */
  readonly rule: string;
  readonly line: number;
  /** A description without the value: `POSTGRES_PASSWORD: a literal of length 13`. */
  readonly description: string;
  /** The report line: `  path:line  description`. */
  readonly report: string;
  /**
   * The value, ONLY for the fingerprint. A function, not a field: `JSON.stringify`
   * of a finding will not output it, and the report formats are built from an explicit list of fields.
   */
  readonly secret: () => string;
}
