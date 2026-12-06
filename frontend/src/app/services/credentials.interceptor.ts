import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../../environments/environment';

/**
 * Sends cookies with every call to our API. In production the app and API
 * share an origin and the browser would send them anyway; in development the
 * app (localhost:4200) and API (localhost:5001) are different origins, and
 * browsers only include cookies on such requests when asked to.
 */
export const credentialsInterceptor: HttpInterceptorFn = (req, next) =>
  req.url.startsWith(environment.apiConfig.baseUrl) ? next(req.clone({ withCredentials: true })) : next(req);
