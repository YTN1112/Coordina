import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { CreateEventRequest, Event } from '../models/event';
import { AvailabilityDocument, EventAvailability, SlotKey } from '../models/availability';
import { environment } from '../../environments/environment';

/**
 * Talks to `/api/events`. The server knows who the user is from the session
 * cookie (see AuthService), so no user id is ever sent from here.
 */
@Injectable({
  providedIn: 'root'
})
export class EventService {

  private apiUrl = `${environment.apiConfig.baseUrl}/events`;

  constructor(private http: HttpClient) {}

  /** Events the signed-in user organizes or takes part in. */
  getEvents(): Observable<Event[]> {
    return this.http.get<Event[]>(this.apiUrl);
  }

  getEventById(id: string): Observable<Event> {
    return this.http.get<Event>(`${this.apiUrl}/${id}`);
  }

  createEvent(request: CreateEventRequest): Observable<Event> {
    return this.http.post<Event>(this.apiUrl, request);
  }

  getAvailability(eventId: string): Observable<EventAvailability> {
    return this.http.get<EventAvailability>(`${this.apiUrl}/${eventId}/availability`);
  }

  saveAvailability(
    eventId: string,
    optimal: SlotKey[],
    couldWork: SlotKey[],
  ): Observable<AvailabilityDocument> {
    return this.http.put<AvailabilityDocument>(`${this.apiUrl}/${eventId}/availability`, {
      optimal,
      couldWork,
    });
  }

  /** Confirms a time; `startAt`/`endAt` are ISO instants computed from the slot and timezone. */
  confirmTime(
    eventId: string,
    slot: SlotKey,
    startAt: string,
    endAt: string,
  ): Observable<Event> {
    return this.http.post<Event>(`${this.apiUrl}/${eventId}/confirm`, { slot, startAt, endAt });
  }
}
