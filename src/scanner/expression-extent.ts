/**
 * The expression of a key value up to its boundary: the first comma, `;` or closing
 * bracket OUTSIDE nested brackets and strings. `apiKey: process.env.API_KEY, region:
 * env.REGION ?? 'x'`: the `apiKey` value ends at the comma: the literal of the neighbouring
 * property does not belong to it. A comma inside a call (`get('KEY', 'x')`) is not a
 * boundary.
 */
export function expressionExtent(text: string): string {
  let depth = 0;
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    if (quote !== '') {
      if (char === '\\') {
        index += 1;
      } else if (char === quote) {
        quote = '';
      }
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char;
    } else if (char === '(' || char === '[' || char === '{') {
      depth += 1;
    } else if (char === ')' || char === ']' || char === '}') {
      if (depth === 0) {
        return text.slice(0, index);
      }
      depth -= 1;
    } else if ((char === ',' || char === ';') && depth === 0) {
      return text.slice(0, index);
    }
  }
  return text;
}
