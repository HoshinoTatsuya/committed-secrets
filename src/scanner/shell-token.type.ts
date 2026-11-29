/** A command word: text without quotes; `literal` means without shell substitutions (`$`, backticks). */
export interface ShellToken {
  readonly text: string;
  readonly literal: boolean;
}
