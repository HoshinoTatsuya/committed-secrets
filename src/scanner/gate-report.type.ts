import type { ReportedFinding } from './reported-finding.type';

/** The run result for machine formats: only new findings, without values. */
export interface GateReport {
  readonly findings: readonly ReportedFinding[];
  readonly version: string;
  /** The repository HEAD (for GitLab `location.commit`), `null` without commits. */
  readonly head: string | null;
  readonly startedAt: Date;
  readonly finishedAt: Date;
}
