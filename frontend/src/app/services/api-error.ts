import { HttpErrorResponse } from '@angular/common/http';

/** Turns an API error into a message for the user (the API answers `{ message }`). */
export function apiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Could not reach the server. Check your connection and try again.';
    const message = (err.error as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}
