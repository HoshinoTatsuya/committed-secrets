/** A finding in a report: without the value; the fingerprint is for the baseline and for tracking in an MR. */
export interface ReportedFinding {
  readonly file: string;
  readonly line: number;
  /** The commit where the blob appeared (a history scan), otherwise `null`. */
  readonly commit: string | null;
  readonly key: string;
  readonly rule: string;
  readonly description: string;
  readonly fingerprint: string;
}
