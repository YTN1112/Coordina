import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { apiErrorMessage } from './api-error';
import { takeReturnTo } from './return-to';

/**
 * "Try the demo" / "Continue as guest": creates a guest session and opens
 * either the page the visitor was invited to or, if none, their demo event.
 */
@Injectable({ providedIn: 'root' })
export class DemoLauncher {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly starting = signal(false);
  readonly error = signal<string | null>(null);

  start(name?: string): void {
    if (this.starting()) return;
    this.starting.set(true);
    this.error.set(null);
    this.auth.startDemo(name).subscribe({
      next: (eventId) => {
        this.starting.set(false);
        const returnTo = takeReturnTo();
        if (returnTo) this.router.navigateByUrl(returnTo);
        else this.router.navigate(['/event', eventId]);
      },
      error: (err) => {
        this.starting.set(false);
        this.error.set(apiErrorMessage(err, 'Could not start the demo. Please try again.'));
      },
    });
  }
}
