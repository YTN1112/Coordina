import { NgModule, isDevMode } from '@angular/core';
import { RouterModule, Routes, UrlSegment } from '@angular/router';
import { AppComponent } from './app.component';
import { HomeComponent } from './components/home/home.component';
import { EventListComponent } from './components/event-list/event-list.component';
import { UpcomingEventsComponent } from './components/upcoming-events/upcoming-events-component';
import { PastEventsComponent } from './components/past-events/past-events.component';
import { authGuard } from './services/auth.guard';
import { MsalRedirectComponent } from '@azure/msal-angular';


export const routes: Routes = [
  { path: '', component: HomeComponent },    
  { path: 'events', component: EventListComponent, canActivate: [authGuard] },
  {
    path: 'create',
    loadComponent: () =>
      import('./components/create-event/create-event.component').then(m => m.CreateEventComponent),
    canActivate: [authGuard]
  },
  {
    path: 'event/:id',
    loadComponent: () =>
      import('./components/event-detail/event-detail.component').then(m => m.EventDetailComponent),
    canActivate: [authGuard]
  },
  { path: 'upcoming-events', component: UpcomingEventsComponent, canActivate: [authGuard] },
  { path: 'past-events', component: PastEventsComponent, canActivate: [authGuard] },
  { path: 'auth', component: MsalRedirectComponent },
  // Dev-only availability preview with fake data; see dev-preview/dev-preview.routes.ts.
  ...(isDevMode()
    ? [{
        // Single-segment URL `/dev-availability`, posing as event id `demo`.
        matcher: (segments: UrlSegment[]) =>
          segments.length === 1 && segments[0].path === 'dev-availability'
            ? { consumed: segments, posParams: { id: new UrlSegment('demo', {}) } }
            : null,
        loadChildren: () => import('./dev-preview/dev-preview.routes').then(m => m.DEV_PREVIEW_ROUTES)
      }]
    : []),
  { path: '**', redirectTo: '' }               // Wildcard route
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}