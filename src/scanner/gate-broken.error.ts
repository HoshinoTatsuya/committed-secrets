/** The gate could not check: the reason is the text, the exit code is 2. */
export class GateBrokenError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = GateBrokenError.name;
  }
}
