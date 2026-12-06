/**
 * DEV-ONLY preview of the event page with fake data, so the availability grid can be
 * tried without a backend or a Microsoft login: run `ng serve` and open
 * http://localhost:4200/dev-availability. Add `?organizer=0` to view it as a
 * participant, or `?failSave` to see the save error state.
 *
 * Registered only when Angular runs in dev mode (see app-routing.module.ts), never in
 * production builds. To remove: delete this folder and the `dev-availability` route.
 */
import { Injectable } from '@angular/core';
import { Routes } from '@angular/router';
import { Observable, delay, of, throwError } from 'rxjs';
import { EventService } from '../services/event-service';
import { AuthService } from '../services/auth.service';
import { Event } from '../models/event';
import { AvailabilityDocument, AvailabilityResponse, EventAvailability, SlotKey } from '../models/availability';
import { browserTimeZone, generateSlotKeys, summarize, todayIso } from '../services/slots';
import { UserRole } from '../models/user';

const ME = 'demo-me';
const organizerParam = new URLSearchParams(location.search).get('organizer');
const ORGANIZER_ID = organizerParam === '0' ? 'demo-ana' : ME;

function nextDays(count: number): string[] {
  const today = todayIso();
  const [y, m, d] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1, d + 2 + i)).toISOString().slice(0, 10),
  );
}

@Injectable()
class DemoEventService {
  private event: Event = {
    _id: 'demo',
    name: 'Quarterly planning (demo data)',
    description: 'Fake event served by the dev preview. Nothing is sent to a server.',
    location: 'Room 204',
    status: 'proposed',
    organizerid: {
      _id: ORGANIZER_ID,
      name: ORGANIZER_ID === ME ? 'You (demo)' : 'Ana',
      userEmail: 'organizer@example.com',
      userName: 'organizer',
      numEvents: '1',
      role: UserRole.ORGANIZER,
    },
    participantsid: [],
    dates: nextDays(5),
    dayStartMinutes: 9 * 60,
    dayEndMinutes: 17 * 60,
    slotMinutes: 30,
    timezone: browserTimeZone(),
  };
  private readonly slots = generateSlotKeys(this.event as Required<Event>);
  private responses: AvailabilityResponse[] = this.fakeResponses();

  getEventById(): Observable<Event> {
    return of(this.event).pipe(delay(150));
  }

  getAvailability(): Observable<EventAvailability> {
    const group = summarize(this.slots, this.responses);
    return of({ slots: this.slots, responses: this.responses, ...group }).pipe(delay(150));
  }

  saveAvailability(_id: string, userId: string, optimal: SlotKey[], couldWork: SlotKey[]): Observable<AvailabilityDocument> {
    if (new URLSearchParams(location.search).has('failSave')) {
      return throwError(() => new Error('demo failure')).pipe(delay(400));
    }
    this.responses = [
      ...this.responses.filter((r) => r.user._id !== userId),
      { user: { _id: userId, name: 'You' }, optimal, couldWork },
    ];
    return of({ _id: 'a', eventId: 'demo', userId, optimal, couldWork }).pipe(delay(400));
  }

  confirmTime(_id: string, _userId: string, _slot: SlotKey, startAt: string, endAt: string): Observable<Event> {
    this.event = { ...this.event, status: 'scheduled', eventtimeid: { startAt, endAt } };
    return of(this.event).pipe(delay(400));
  }

  /** A few people with overlapping afternoons so the heatmap has something to show. */
  private fakeResponses(): AvailabilityResponse[] {
    const people = ['Ana', 'Ben', 'Chloe', 'Dev', 'Emi'];
    return people.map((name, p) => {
      const optimal: SlotKey[] = [];
      const couldWork: SlotKey[] = [];
      this.slots.forEach((key, i) => {
        const day = Math.floor(i / 16);
        const row = i % 16;
        const score = (row * 7 + day * 5 + p * 11) % 13;
        if (row >= 8 && row < 12 && day === 2 && p < 4) optimal.push(key);
        else if (score < 2) optimal.push(key);
        else if (score < 4) couldWork.push(key);
      });
      return { user: { _id: `demo-${name.toLowerCase()}`, name }, optimal, couldWork };
    });
  }
}

export const DEV_PREVIEW_ROUTES: Routes = [
  {
    path: '',
    providers: [
      { provide: EventService, useClass: DemoEventService },
      { provide: AuthService, useValue: { getUserId: () => ME } },
    ],
    loadComponent: () =>
      import('../components/event-detail/event-detail.component').then((m) => m.EventDetailComponent),
  },
];
