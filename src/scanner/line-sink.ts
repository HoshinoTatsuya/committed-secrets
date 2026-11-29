import { codePoints } from './code-points';
import type { Finding } from './finding.type';

/**
 * The findings of one line. One literal gives one finding: a value already named
 * by one rule is not named by a second rule (a token inside a key value,
 * a token in a URL password, a command flag and an assignment on the same line).
 */
export class LineSink {
  private readonly secrets: string[] = [];

  public readonly findings: Finding[] = [];

  public constructor(
    private readonly shown: string,
    private readonly line: number,
  ) {}

  /** `dedupe: false`: a finding without a literal value (a PEM header): it is not compared with its neighbours. */
  public add(key: string, rule: string, description: string, secret: string, dedupe = true): void {
    if (
      dedupe &&
      this.secrets.some((seen) => seen.includes(secret) || (codePoints(seen) >= 4 && secret.includes(seen)))
    ) {
      return;
    }
    if (dedupe) {
      this.secrets.push(secret);
    }
    this.findings.push({
      key,
      rule,
      line: this.line,
      description,
      report: `  ${this.shown}:${this.line}  ${description}`,
      secret: () => secret,
    });
  }

  /** A "literal" finding: the key and the length, without the value. */
  public literal(key: string, rule: string, value: string): void {
    this.add(key, rule, `${key}: a literal of length ${codePoints(value)}`, value);
  }
}
