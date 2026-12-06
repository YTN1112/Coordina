import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EventService } from '../../services/event-service';
import { Event } from '../../models/event';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { formatDate, sortedDates } from '../../services/slots';




@Component({
  selector: 'app-upcoming-events',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './upcoming-events-component.html',
  styleUrls: ['./upcoming-events.component.css']
})
export class UpcomingEventsComponent implements OnInit {
  events: Event[] = [];

    constructor(
      private eventService: EventService, 
      private router: Router,
      private authService: AuthService  // NEW
  ) {}

  ngOnInit(): void {
    this.loadEvents();
  }


  loadEvents(): void {
    const userId = this.authService.getUserId(); // Get the current user's MongoDB _id
    this.eventService.getEvents(userId || undefined).subscribe({
      next: (data) => {
        const now = new Date();
        // Events without a confirmed time are still being scheduled, so they are upcoming.
        this.events = data.filter(event =>
          !event.eventtimeid || new Date(event.eventtimeid.startAt) > now
        );
      },
      error: (err) => console.error('Error fetching events', err)
    });
  }
  /** e.g. "Dec 10 – Dec 14" for an event that is still finding a time. */
  proposedRange(event: Event): string | null {
    const dates = event.dates?.length ? sortedDates(event.dates) : null;
    if (!dates) return null;
    const fmt = (d: string) => formatDate(d, { month: 'short', day: 'numeric' });
    return dates.length > 1 ? `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}` : fmt(dates[0]);
  }

  openEvent(id: string): void {
    this.router.navigate(['/event', id]);
  }
}