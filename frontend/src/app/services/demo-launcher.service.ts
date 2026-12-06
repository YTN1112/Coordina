import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { apiErrorMessage } from './api-error';

/** "Try the demo": creates a guest sandbox and opens its pre-filled event. */
@Injectable({ providedIn: 'root' })
export class DemoLauncher {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly starting = signal(false);
  readonly error = signal<string | null>(null);

  start(): void {
    if (this.starting()) return;
    this.starting.set(true);
    this.error.set(null);
    this.auth.startDemo().subscribe({
      next: (eventId) => {
        this.starting.set(false);
        this.router.navigate(['/event', eventId]);
      },
      error: (err) => {
        this.starting.set(false);
        this.error.set(apiErrorMessage(err, 'Could not start the demo. Please try again.'));
      },
    });
  }
}
