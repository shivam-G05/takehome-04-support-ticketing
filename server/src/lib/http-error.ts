/**
 * An error that maps directly to an HTTP response. Services throw these so the
 * message the user sees is decided next to the rule that refused the action.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}
