/**
 * Markdown code block languages whose lines are judged as CODE (a quoted
 * literal, a default literal), not as configuration (an unquoted
 * value). A block without a language or with a configuration language (`yaml`, `env`, `sh`,
 * `dockerfile`, `ini`…) is still configuration: there are commands and `KEY=…` there.
 */
export const MARKDOWN_CODE_LANGUAGES: ReadonlySet<string> = new Set([
  'ts',
  'typescript',
  'tsx',
  'js',
  'javascript',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'python',
  'go',
  'java',
  'kotlin',
  'kt',
  'scala',
  'rust',
  'rs',
  'rb',
  'ruby',
  'php',
  'cs',
  'csharp',
  'c#',
  'swift',
  'dart',
  'c',
  'cpp',
  'c++',
]);
