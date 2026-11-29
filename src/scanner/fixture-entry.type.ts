/** A fixture list entry: the file, the keys and how many findings of EACH key it exempts. */
export interface FixtureEntry {
  readonly file: string;
  readonly keys: readonly string[];
  readonly count: number;
}
