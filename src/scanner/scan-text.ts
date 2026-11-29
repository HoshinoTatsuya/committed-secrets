import type { Finding } from './finding.type';
import { TextScanner } from './text-scanner';

/** The findings of a file by its text; `shown` is the path in the report (the file class is chosen by it too). */
export function scanText(shown: string, text: string, placeholders: ReadonlySet<string>): Finding[] {
  return new TextScanner(shown, placeholders).scan(text);
}
