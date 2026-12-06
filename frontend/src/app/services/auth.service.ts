import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { MsalService } from '@azure/msal-angular';
import { AccountInfo } from '@azure/msal-browser';
import { Observable, catchError, defer, finalize, firstValueFrom, from, map, of, shareReplay, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../environments/environment';

/** The signed-in user, as the server describes them (GET /api/auth/me). */
export interface SessionUser {
  _id: string;
  name: string;
  isGuest: boolean;
  /** For guests: "demo" (Try the demo) or "invite" (answered an invite link by name). */
  guestKind?: 'demo' | 'invite';
  userEmail?: string;
}

/**
 * Who is signed in.
 *
 * The server is the source of truth: it keeps an httpOnly, signed session
 * cookie that page scripts cannot read or forge. This service asks the server
 * who the user is and keeps the answer in a signal.
 *
 * Three ways to get a session:
 * - "Try the demo": POST /api/auth/demo creates a demo guest with a pre-filled
 *   sandbox; everything is deleted after 24 hours.
 * - "Continue as guest" on an invite link: POST /api/auth/guest creates a
 *   named guest whose answers stay; they cannot create events.
 * - Microsoft: MSAL signs in, then the Microsoft ID token is sent to
 *   POST /api/auth/microsoft, which verifies it and sets the cookie.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly msal = inject(MsalService);
  private readonly api = `${environment.apiConfig.baseUrl}/auth`;

  private readonly user = signal<SessionUser | null>(null);
  /** The signed-in user, or null. */
  readonly currentUser = this.user.asReadonly();
  readonly isGuest = computed(() => !!this.user()?.isGuest);
  /** A "Try the demo" visitor (a guest with no recorded kind is one too). */
  readonly isDemoGuest = computed(() => this.isGuest() && this.user()?.guestKind !== 'invite');
  /** Someone answering an invite link as a guest: can answer events, cannot create them. */
  readonly isInvitedGuest = computed(() => this.isGuest() && this.user()?.guestKind === 'invite');

  /** In-flight or finished session check, shared by everyone who asks. */
  private session$: Observable<SessionUser | null> | null = null;

  isLoggedIn(): boolean {
    return this.user() !== null;
  }

  getUserName(): string | null {
    return this.user()?.name ?? null;
  }

  /** The signed-in user's id, or null. */
  getUserId(): string | null {
    return this.user()?._id ?? null;
  }

  /**
   * Resolves the current session once: asks the server, and if there is no
   * session but MSAL has a Microsoft account, exchanges its ID token for one.
   * Route guards and the app shell call this; later calls reuse the result.
   */
  ensureSession(): Observable<SessionUser | null> {
    this.session$ ??= this.fetchMe().pipe(
      switchMap((user) => (user ? of(user) : this.exchangeMicrosoftToken())),
      tap((user) => this.user.set(user)),
      catchError(() => {
        this.user.set(null);
        return of(null);
      }),
      shareReplay(1),
    );
    return this.session$;
  }

  /** Forget the cached answer, e.g. right after MSAL finishes a sign-in redirect. */
  refreshSession(): Observable<SessionUser | null> {
    this.session$ = null;
    return this.ensureSession();
  }

  /** Starts a demo sandbox; resolves with the id of the guest's demo event. */
  startDemo(): Observable<string> {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return this.startGuestSession(`${this.api}/demo`, { timezone });
  }

  /** Answers an invite link as a named guest (no sandbox); resolves with the event id. */
  joinAsGuest(name: string, eventId: string): Observable<string> {
    return this.startGuestSession(`${this.api}/guest`, { name: name.trim(), eventId });
  }

  private startGuestSession(url: string, body: object): Observable<string> {
    return this.http.post<{ user: SessionUser; eventId: string }>(url, body).pipe(
      tap(({ user }) => {
        this.user.set(user);
        this.session$ = of(user);
      }),
      map(({ eventId }) => eventId),
    );
  }

  loginWithMicrosoft(): void {
    this.msal.loginRedirect();
  }

  logout(): void {
    const hadMicrosoftAccount = this.msal.instance.getAllAccounts().length > 0;
    this.http
      .post(`${this.api}/logout`, {})
      .pipe(
        catchError(() => of(null)),
        finalize(() => {
          this.user.set(null);
          this.session$ = of(null);
          if (hadMicrosoftAccount) {
            this.msal.logoutRedirect();
          } else {
            window.location.assign('/');
          }
        }),
      )
      .subscribe();
  }

  private fetchMe(): Observable<SessionUser | null> {
    return this.http.get<SessionUser>(`${this.api}/me`).pipe(
      catchError((err: HttpErrorResponse) => (err.status === 401 ? of(null) : throwError(() => err))),
    );
  }

  /** If MSAL holds a Microsoft account, trade a fresh ID token for a session cookie. */
  private exchangeMicrosoftToken(): Observable<SessionUser | null> {
    return defer(() => {
      const instance = this.msal.instance;
      const account = instance.getActiveAccount() ?? instance.getAllAccounts()[0];
      if (!account) return of(null);
      return from(this.freshIdToken(account)).pipe(
        switchMap((idToken) =>
          idToken ? this.http.post<SessionUser>(`${this.api}/microsoft`, { idToken }) : of(null),
        ),
        catchError(() => of(null)),
      );
    });
  }

  private async freshIdToken(account: AccountInfo): Promise<string | null> {
    try {
      const result = await this.msal.instance.acquireTokenSilent({ account, scopes: ['openid', 'profile'] });
      return result.idToken || account.idToken || null;
    } catch {
      return account.idToken ?? null;
    }
  }
}

/** For guards: wait for the session check, then report whether someone is signed in. */
export async function isSignedIn(auth: AuthService): Promise<boolean> {
  return (await firstValueFrom(auth.ensureSession())) !== null;
}
