/** Project settings: `committed-secrets.json` at the project root. */
export interface GateConfig {
  readonly minFiles: number;
  readonly requiredKinds: readonly string[];
  readonly fixturesPath: string;
  readonly deliveryPattern: string;
  readonly serviceCodeRoot: string;
  readonly extraPlaceholders: readonly string[];
  /** Service code that the fixture list exempts: specs and test harnesses (regular expressions). */
  readonly testCodePatterns: readonly string[];
  /** The baseline (fingerprints of accepted findings) or `null`. */
  readonly baselinePath: string | null;
}
