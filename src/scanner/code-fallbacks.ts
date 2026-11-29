import { expressionExtent } from './expression-extent';
import type { LineSink } from './line-sink';
import { isSecretKey } from './secret-key';
import { isLiteralSecret, literalParts } from './secret-value';

/**
 * A default literal in code: the value under a secret key is an expression, but
 * it has a literal for the "not set" case (`process.env.X ?? 'literal'`,
 * `config.get('KEY', 'literal')`, `.default('literal')`, `Buffer.from('…')`).
 * Such a literal goes to production as soon as somebody forgets to set the variable.
 */
export class CodeFallbacks {
  /** A backtick: in `u` mode it cannot be escaped in a regex. */
  private static readonly BT = '`';

  private static readonly QUOTED =
    String.raw`("[^"\n]*"|'[^'\n]*'|${CodeFallbacks.BT}[^${CodeFallbacks.BT}\n]*${CodeFallbacks.BT})`;

  /**
   * The key, the operator and the expression up to the end of the statement. The expression is in a LOOKAHEAD:
   * previously the match consumed the line to the end, and a key to the right of the first
   * assignment (`const c = { apiKey: … }`) was not considered at all. The value
   * boundary is `expressionExtent`.
   */
  private static readonly ASSIGNMENT = new RegExp(
    String.raw`(?<kq>["'${CodeFallbacks.BT}]?)(?<![\p{L}\p{N}\p{M}_$.-])(?<key>[A-Za-z_][A-Za-z0-9_]*)\k<kq>\s*(?::\s*[A-Za-z_][\w.<>\[\]|, ]*?\s*=|:=|=>|:|=)(?!=)\s*(?=(?<expr>[^;\n]*))`,
    'gu',
  );

  private static readonly GETTER =
    String.raw`\b(?:get|getenv|getEnv|get_env|getOrDefault|getString|getValue|fetch|env|config)\s*(?:<[^<>()\n]*>)?\s*\(`;

  /** Default literal forms in an expression under a secret key. */
  private static readonly FORMS: readonly RegExp[] = [
    new RegExp(String.raw`(?:\?\?|\|\||\bor\b|\?:)\s*${CodeFallbacks.QUOTED}`, 'gu'),
    new RegExp(
      String.raw`\.(?:default|defaultValue|withDefault|unwrap_or|unwrapOr|getOrElse|orElse|getOrDefault)\s*\(\s*${CodeFallbacks.QUOTED}`,
      'gu',
    ),
    new RegExp(
      String.raw`${CodeFallbacks.GETTER}\s*${CodeFallbacks.QUOTED}\s*,\s*${CodeFallbacks.QUOTED}`,
      'gu',
    ),
    new RegExp(
      String.raw`\b(?:Buffer\.from|bytes\.fromhex|bytes\.fromHex|hex\.DecodeString|atob|b64decode|decode64)\s*\(\s*${CodeFallbacks.QUOTED}`,
      'gu',
    ),
  ];

  /** An environment variable with a secret name and a default literal, under any key. */
  private static readonly ENV_DEFAULT = new RegExp(
    String.raw`(?:process\.env|import\.meta\.env|Deno\.env|os\.environ|\bENV|\benv)(?:\.([A-Za-z_]\w*)|\[\s*["']([^"'\n]+)["']\s*\])\s*(?:\?\?|\|\||\bor\b)\s*${CodeFallbacks.QUOTED}`,
    'gu',
  );

  /** Reading a setting with a secret name and a default literal: `get('DB_PASSWORD', '…')`. */
  private static readonly NAMED_GETTER = new RegExp(
    String.raw`${CodeFallbacks.GETTER}\s*${CodeFallbacks.QUOTED}\s*,\s*${CodeFallbacks.QUOTED}`,
    'gu',
  );

  /** A cheap cutoff: without these substrings there are no forms in the line. */
  private static readonly HINT =
    /\?\?|\|\||\bor\b|\?:|default|get|env|fetch|config|unwrap|orElse|Buffer|bytes|hex|atob|decode/u;

  public static scan(line: string, sink: LineSink, placeholders: ReadonlySet<string>): void {
    if (!CodeFallbacks.HINT.test(line)) {
      return;
    }
    const report = (key: string, quoted: string | undefined): void => {
      // A substitution inside a template (`'${…}'`) is an expression, not a literal: the same parts as for a key.
      for (const value of literalParts((quoted ?? '').slice(1, -1))) {
        if (isLiteralSecret(value, placeholders)) {
          sink.add(
            key,
            'fallback-literal',
            `${key}: a default literal of length ${[...value].length}`,
            value,
          );
        }
      }
    };
    for (const match of line.matchAll(CodeFallbacks.ASSIGNMENT)) {
      const key = match.groups?.key ?? '';
      // A ternary operator (`flag ? 'token' : 'modifier'`) is not a key–value pair.
      if (!isSecretKey(key) || line.slice(0, match.index).trimEnd().endsWith('?')) {
        continue;
      }
      const expr = expressionExtent(match.groups?.expr ?? '');
      for (const form of CodeFallbacks.FORMS) {
        for (const found of expr.matchAll(form)) {
          report(key, found.at(-1));
        }
      }
    }
    for (const match of line.matchAll(CodeFallbacks.ENV_DEFAULT)) {
      const name = match[1] ?? match[2] ?? '';
      if (isSecretKey(name)) {
        report(name, match[3]);
      }
    }
    for (const match of line.matchAll(CodeFallbacks.NAMED_GETTER)) {
      const name = (match[1] ?? '').slice(1, -1);
      if (isSecretKey(name)) {
        report(name, match[2]);
      }
    }
  }
}
