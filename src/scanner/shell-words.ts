import type { ShellToken } from './shell-token.type';

/**
 * Command words without executing them: shell parsing (quotes, escaping,
 * command separators) and the exec form (`["redis-server", "--requirepass", "…"]`).
 * The goal is to find "flag → value" pairs, not to reimplement bash: a substitution
 * (`$X`, `$(…)`, backticks) marks the word as NOT a literal.
 */
export class ShellWords {
  /** Command separators: `;`, `|`, `&`, brackets, redirections, a line break. */
  private static readonly SEPARATORS = new Set([';', '|', '&', '(', ')', '<', '>', '\n', '\r']);

  /**
   * An array without nested brackets; the string before it (`spawn('redis-cli', [...])`) is
   * the command name. Brackets INSIDE string elements are part of the element:
   * `'http://[::1]:8080'`, `'if [ -f x ]; then …'` used to break the parsing of the whole array.
   */
  private static readonly ARRAY =
    /(?:(["'`])([^"'`\n]*)\1\s*,\s*)?\[((?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`\n]*`|[^[\]"'`\n])*)\]/gu;

  /** The commands of a line: words split by separators. */
  public static segments(text: string): ShellToken[][] {
    const segments: ShellToken[][] = [];
    let current: ShellToken[] = [];
    let word = '';
    let started = false;
    let literal = true;
    const flush = (): void => {
      if (started) {
        current.push({ text: word, literal });
      }
      word = '';
      started = false;
      literal = true;
    };
    const cut = (): void => {
      flush();
      if (current.length > 0) {
        segments.push(current);
      }
      current = [];
    };
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index] as string;
      if (char === ' ' || char === '\t') {
        flush();
      } else if (ShellWords.SEPARATORS.has(char)) {
        cut();
      } else if (char === "'") {
        started = true;
        const end = text.indexOf("'", index + 1);
        const stop = end === -1 ? text.length : end;
        word += text.slice(index + 1, stop);
        index = stop;
      } else if (char === '"') {
        started = true;
        index += 1;
        while (index < text.length && text[index] !== '"') {
          const inner = text[index] as string;
          if (inner === '\\' && index + 1 < text.length) {
            index += 1;
            word += text[index];
          } else {
            literal = literal && inner !== '$' && inner !== '`';
            word += inner;
          }
          index += 1;
        }
      } else if (char === '\\') {
        started = true;
        if (index + 1 < text.length) {
          index += 1;
          word += text[index];
        }
      } else {
        started = true;
        literal = literal && char !== '$' && char !== '`';
        word += char;
      }
    }
    cut();
    return segments;
  }

  /**
   * The arrays of a line as word lists: the compose/Dockerfile/k8s exec form and
   * argument arrays in code. A quoted element is a literal; an unquoted one is
   * a literal only in configuration (`[redis-server, --requirepass, x]` YAML), in
   * code it is an expression.
   */
  public static arrays(line: string, bareLiteral: boolean): ShellToken[][] {
    const arrays: ShellToken[][] = [];
    for (const match of line.matchAll(ShellWords.ARRAY)) {
      const items = ShellWords.items(match[3] ?? '', bareLiteral);
      if (match[2] !== undefined) {
        items.unshift({ text: match[2], literal: !match[2].includes('$') });
      }
      if (items.length >= 2) {
        arrays.push(items);
      }
    }
    return arrays;
  }

  private static items(content: string, bareLiteral: boolean): ShellToken[] {
    const raw: string[] = [];
    let current = '';
    let quote = '';
    for (let index = 0; index < content.length; index += 1) {
      const char = content[index] as string;
      if (quote !== '') {
        current += char;
        if (char === '\\' && index + 1 < content.length) {
          index += 1;
          current += content[index];
        } else if (char === quote) {
          quote = '';
        }
      } else if (char === ',') {
        raw.push(current.trim());
        current = '';
      } else {
        if (char === '"' || char === "'" || char === '`') {
          quote = char;
        }
        current += char;
      }
    }
    raw.push(current.trim());
    return raw
      .filter((item) => item !== '')
      .map((item) => {
        const quoted = /^(["'`])([\s\S]*)\1$/u.exec(item);
        if (quoted !== null) {
          const text = (quoted[2] ?? '').replace(/\\(.)/gu, '$1');
          return { text, literal: !text.includes('$') };
        }
        return { text: item, literal: bareLiteral && /^[^\s'"`$]+$/u.test(item) };
      });
  }
}
