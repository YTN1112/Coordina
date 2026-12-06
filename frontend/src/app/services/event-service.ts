import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { CreateEventRequest, Event } from '../models/event';
import { AvailabilityDocument, EventAvailability, SlotKey } from '../models/availability';
import { environment } from '../../environments/environment';

/**
 * Talks to `/api/events`. Until the backend reads the user from a login cookie,
 * the current user's id is sent as `userId` (see docs/availability-design.md).
 */
@Injectable({
  providedIn: 'root'
})
export class EventService {

  private apiUrl = `${environment.apiConfig.baseUrl}/events`;

  constructor(private http: HttpClient) {}

  getEvents(userId?: string): Observable<Event[]> {
    let params = new HttpParams();
    if (userId) {
      params = params.set('userId', userId);
    }
    return this.http.get<Event[]>(this.apiUrl, { params });
  }

  getEventById(id: string): Observable<Event> {
    return this.http.get<Event>(`${this.apiUrl}/${id}`);
  }

  createEvent(request: CreateEventRequest, userId: string): Observable<Event> {
    return this.http.post<Event>(this.apiUrl, { ...request, userId });
  }

  getAvailability(eventId: string): Observable<EventAvailability> {
    return this.http.get<EventAvailability>(`${this.apiUrl}/${eventId}/availability`);
  }

  saveAvailability(
    eventId: string,
    userId: string,
    optimal: SlotKey[],
    couldWork: SlotKey[],
  ): Observable<AvailabilityDocument> {
    return this.http.put<AvailabilityDocument>(`${this.apiUrl}/${eventId}/availability`, {
      userId,
      optimal,
      couldWork,
    });
  }

  /** Confirms a time; `startAt`/`endAt` are ISO instants computed from the slot and timezone. */
  confirmTime(
    eventId: string,
    userId: string,
    slot: SlotKey,
    startAt: string,
    endAt: string,
  ): Observable<Event> {
    return this.http.post<Event>(`${this.apiUrl}/${eventId}/confirm`, { userId, slot, startAt, endAt });
  }
}
