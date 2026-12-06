import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from './auth.service';
import { apiErrorMessage } from './api-error';
import { takeReturnTo } from './return-to';

/**
 * Starts guest sessions from the UI:
 * - start(): "Try the demo", opens the visitor's own sandbox event.
 * - joinAsGuest(): "Continue as guest" on an invite link, opens that event.
 */
@Injectable({ providedIn: 'root' })
export class DemoLauncher {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly starting = signal(false);
  readonly error = signal<string | null>(null);

  start(): void {
    this.run(this.auth.startDemo(), 'Could not start the demo. Please try again.', () => {
      // A demo is its own thing: drop any invite the visitor had not answered,
      // so a later page load does not jump to it.
      takeReturnTo();
    });
  }

  joinAsGuest(name: string, eventId: string): void {
    if (!name.trim()) {
      this.error.set('Please enter your name.');
      return;
    }
    this.run(this.auth.joinAsGuest(name, eventId), 'Could not open the event. Please try again.', () => {
      takeReturnTo();
    });
  }

  private run(session$: Observable<string>, fallbackError: string, beforeNavigate: () => void): void {
    if (this.starting()) return;
    this.starting.set(true);
    this.error.set(null);
    session$.subscribe({
      next: (eventId) => {
        this.starting.set(false);
        beforeNavigate();
        this.router.navigate(['/event', eventId]);
      },
      error: (err) => {
        this.starting.set(false);
        this.error.set(apiErrorMessage(err, fallbackError));
      },
    });
  }
}
