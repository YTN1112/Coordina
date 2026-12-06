import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, isSignedIn } from './auth.service';

/**
 * Lets the route through if there is a session (guest or Microsoft);
 * otherwise sends the visitor to the home page, which offers both ways in.
 * Replaces MsalGuard, which only knew about Microsoft accounts.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (await isSignedIn(auth)) return true;
  return router.createUrlTree(['/'], { queryParams: { signin: 'required', next: state.url } });
};
