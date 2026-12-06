import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, concatMap, debounceTime, map, of } from 'rxjs';
import { EventService } from '../../services/event-service';
import { AuthService } from '../../services/auth.service';
import { apiErrorMessage } from '../../services/api-error';
import { Event, scheduleOf } from '../../models/event';
import {
  AvailabilityResponse,
  AvailabilitySelection,
  EventAvailability,
  SlotKey,
} from '../../models/availability';
import {
  browserTimeZone,
  formatDate,
  formatInstantRange,
  formatMinutes,
  formatSlotRange,
  generateSlotKeys,
  instantToSlotKey,
  parseSlotKey,
  selectionFromLists,
  selectionToLists,
  slotRangeToIso,
  sortedDates,
  summarize,
} from '../../services/slots';
import { AvailabilityPainterComponent } from '../availability-painter/availability-painter.component';
import { AvailabilityHeatmapComponent } from '../availability-heatmap/availability-heatmap.component';

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 600;
const MAX_MEETING_MINUTES = 8 * 60;

@Component({
  selector: 'app-event-detail',
  standalone: true,
  imports: [RouterModule, AvailabilityPainterComponent, AvailabilityHeatmapComponent],
  templateUrl: './event-detail.component.html',
  styleUrls: ['./event-detail.component.css'],
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
})
export class EventDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly eventService = inject(EventService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly event = signal<Event | null>(null);
  readonly loadError = signal<string | null>(null);
  private readonly userId = signal<string | null>(this.auth.getUserId());

  // ----- Event facts -----
  readonly schedule = computed(() => scheduleOf(this.event()));
  readonly slots = computed(() => {
    const s = this.schedule();
    return s ? generateSlotKeys(s) : [];
  });
  readonly isOrganizer = computed(() => {
    const uid = this.userId();
    return !!uid && this.event()?.organizerid?._id === uid;
  });
  readonly isScheduled = computed(() => !!this.event()?.eventtimeid);
  /** Participants that still exist (a guest's account is deleted after 24 hours). */
  readonly participants = computed(() => (this.event()?.participantsid ?? []).filter((p) => !!p));

  // ----- Sharing -----
  /** The address to send people so they can add their availability. */
  readonly inviteLink = computed(() => {
    const id = this.event()?._id;
    return id ? `${window.location.origin}/event/${id}` : '';
  });
  readonly linkCopied = signal(false);
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;
  readonly confirmedTime = computed(() => {
    const e = this.event();
    const t = e?.eventtimeid;
    if (!e || !t) return null;
    const timeZone = e.timezone || 'UTC';
    return { ...formatInstantRange(t.startAt, t.endAt, timeZone), timeZone };
  });
  /** The slot the confirmed time starts in, highlighted on the heatmap. */
  readonly confirmedSlot = computed(() => {
    const e = this.event();
    const s = this.schedule();
    if (!e?.eventtimeid || !s) return null;
    const key = instantToSlotKey(e.eventtimeid.startAt, s.timezone);
    return this.slots().includes(key) ? key : null;
  });
  readonly proposal = computed(() => {
    const s = this.schedule();
    if (!s) return null;
    const dates = sortedDates(s.dates);
    const fmt = (d: string) => formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
    return {
      days: dates.length,
      range: dates.length > 1 ? `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}` : fmt(dates[0]),
      window: `${formatMinutes(s.dayStartMinutes)} – ${formatMinutes(s.dayEndMinutes)}`,
      slotMinutes: s.slotMinutes,
      timeZone: s.timezone,
      differsFromBrowser: s.timezone !== browserTimeZone(),
    };
  });

  // ----- Availability -----
  readonly availability = signal<EventAvailability | null>(null);
  readonly availabilityError = signal<string | null>(null);
  readonly mySelection = signal<AvailabilitySelection>({});
  readonly saveState = signal<SaveState>('idle');
  readonly saveError = signal<string | null>(null);
  private lastSavedJson = '';
  /** Whether the server already holds a response for the current user (even an empty one). */
  private readonly hasServerResponse = signal(false);
  private readonly saves = new Subject<AvailabilitySelection>();

  /** Everyone's responses, with the current user's replaced by what is on screen right now. */
  readonly responses = computed<AvailabilityResponse[]>(() => {
    const uid = this.userId();
    const others = (this.availability()?.responses ?? []).filter((r) => r.user && r.user._id !== uid);
    const mine = selectionToLists(this.mySelection(), this.slots());
    const mineCounts = mine.optimal.length + mine.couldWork.length > 0 || this.hasServerResponse();
    return mineCounts ? [...others, { user: { _id: uid ?? 'me', name: 'You' }, ...mine }] : others;
  });
  readonly group = computed(() => summarize(this.slots(), this.responses()));

  // ----- Confirming a time (organizer) -----
  readonly pickedSlot = signal<SlotKey | null>(null);
  readonly pickedDuration = signal<number | null>(null);
  readonly confirming = signal(false);
  readonly confirmError = signal<string | null>(null);

  readonly canPick = computed(() => this.isOrganizer() && !!this.schedule());
  /** Selected slot: the organizer's pick, else the confirmed slot, else the first best slot. */
  readonly selectedSlot = computed<SlotKey | null>(() =>
    this.canPick() ? (this.pickedSlot() ?? this.confirmedSlot() ?? this.group().best[0] ?? null) : null,
  );
  readonly durationOptions = computed(() => {
    const s = this.schedule();
    const key = this.selectedSlot();
    if (!s || !key) return [];
    const remaining = s.dayEndMinutes - parseSlotKey(key).minutes;
    const options: { value: number; label: string }[] = [];
    for (let m = s.slotMinutes; m <= Math.min(remaining, MAX_MEETING_MINUTES); m += s.slotMinutes) {
      const h = Math.floor(m / 60);
      const label = h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
      options.push({ value: m, label });
    }
    return options;
  });
  readonly duration = computed(() => {
    const options = this.durationOptions();
    if (!options.length) return 0;
    const wanted = this.pickedDuration() ?? Math.max(60, this.schedule()?.slotMinutes ?? 60);
    const fit = options.filter((o) => o.value <= wanted);
    return (fit.length ? fit[fit.length - 1] : options[0]).value;
  });
  readonly selectedLabel = computed(() => {
    const key = this.selectedSlot();
    return key ? formatSlotRange(key, this.duration()) : '';
  });
  readonly selectedCount = computed(() => {
    const key = this.selectedSlot();
    return this.group().summary.find((s) => s.slot === key)?.canAttend ?? 0;
  });
  readonly selectionIsConfirmed = computed(() => {
    const e = this.event();
    const s = this.schedule();
    const key = this.selectedSlot();
    if (!e?.eventtimeid || !s || !key) return false;
    const range = slotRangeToIso(key, this.duration(), s.timezone);
    return (
      Date.parse(range.startAt) === Date.parse(e.eventtimeid.startAt) &&
      Date.parse(range.endAt) === Date.parse(e.eventtimeid.endAt)
    );
  });

  constructor() {
    this.saves
      .pipe(
        debounceTime(SAVE_DEBOUNCE_MS),
        map((selection) => selectionToLists(selection, this.slots())),
        concatMap((lists) => {
          const json = JSON.stringify(lists);
          const eventId = this.event()?._id;
          const uid = this.auth.getUserId();
          if (json === this.lastSavedJson) return of({ ok: true as const, json });
          if (!eventId || !uid) {
            return of({ ok: false as const, message: 'You need to be signed in to save your availability.' });
          }
          this.saveState.set('saving');
          return this.eventService.saveAvailability(eventId, lists.optimal, lists.couldWork).pipe(
            map(() => ({ ok: true as const, json })),
            catchError((err: unknown) =>
              of({ ok: false as const, message: apiErrorMessage(err, 'Could not save your availability.') }),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if (!result.ok) {
          this.saveState.set('error');
          this.saveError.set(result.message);
          return;
        }
        const changed = result.json !== this.lastSavedJson;
        this.lastSavedJson = result.json;
        this.hasServerResponse.set(true);
        if (result.json === this.currentJson()) {
          this.saveState.set('saved');
          if (changed) this.refreshGroup();
        }
      });

    // Leaving the page while a save is waiting for its debounce: send it right away.
    this.destroyRef.onDestroy(() => {
      const eventId = this.event()?._id;
      const uid = this.auth.getUserId();
      if (this.saveState() === 'pending' && eventId && uid && this.currentJson() !== this.lastSavedJson) {
        const { optimal, couldWork } = selectionToLists(this.mySelection(), this.slots());
        this.eventService.saveAvailability(eventId, optimal, couldWork).subscribe({ error: () => {} });
      }
    });
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) return;
    this.eventService.getEventById(id).subscribe({
      next: (data) => {
        this.event.set(data);
        if (scheduleOf(data)) this.loadAvailability();
      },
      error: (err) => {
        console.error('Error fetching event', err);
        this.loadError.set(apiErrorMessage(err, 'Could not load this event.'));
      },
    });
  }

  loadAvailability(): void {
    const eventId = this.event()?._id;
    if (!eventId) return;
    this.availabilityError.set(null);
    this.eventService.getAvailability(eventId).subscribe({
      next: (data) => {
        this.userId.set(this.auth.getUserId());
        const uid = this.userId();
        const mine = data.responses.find((r) => r.user && r.user._id === uid);
        this.hasServerResponse.set(!!mine);
        const selection = mine ? selectionFromLists(mine.optimal, mine.couldWork) : {};
        this.lastSavedJson = JSON.stringify(selectionToLists(selection, this.slots()));
        this.mySelection.set(selection);
        this.availability.set(data);
      },
      error: (err) =>
        this.availabilityError.set(apiErrorMessage(err, 'Could not load availability for this event.')),
    });
  }

  /** Re-reads everyone else's availability without touching what the user is painting. */
  refreshGroup(): void {
    const eventId = this.event()?._id;
    if (!eventId) return;
    this.eventService.getAvailability(eventId).subscribe({
      next: (data) => this.availability.set(data),
      error: () => {},
    });
  }

  onPainted(selection: AvailabilitySelection): void {
    this.userId.set(this.auth.getUserId());
    if (JSON.stringify(selectionToLists(selection, this.slots())) === this.lastSavedJson) {
      if (this.saveState() === 'pending') this.saveState.set('saved');
    } else {
      this.saveState.set('pending');
    }
    this.saveError.set(null);
    this.saves.next(selection);
  }

  retrySave(): void {
    this.lastSavedJson = '';
    this.onPainted(this.mySelection());
  }

  pickDuration(value: string): void {
    this.pickedDuration.set(Number(value));
  }

  confirmTime(): void {
    const e = this.event();
    const s = this.schedule();
    const key = this.selectedSlot();
    const uid = this.auth.getUserId();
    if (!e || !s || !key || !uid || this.confirming()) return;
    const { startAt, endAt } = slotRangeToIso(key, this.duration(), s.timezone);
    this.confirming.set(true);
    this.confirmError.set(null);
    this.eventService.confirmTime(e._id, key, startAt, endAt).subscribe({
      next: (updated) => {
        this.event.set(updated);
        this.pickedSlot.set(null);
        this.confirming.set(false);
      },
      error: (err) => {
        this.confirmError.set(apiErrorMessage(err, 'Could not confirm this time.'));
        this.confirming.set(false);
      },
    });
  }

  /** Copies the invite link; if the clipboard is unavailable, selects it for a manual copy. */
  async copyInviteLink(field: HTMLInputElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.inviteLink());
      this.linkCopied.set(true);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.linkCopied.set(false), 2500);
    } catch {
      field.focus();
      field.select();
    }
  }

  onBeforeUnload(event: BeforeUnloadEvent): void {
    const state = this.saveState();
    if (state === 'pending' || state === 'saving') event.preventDefault();
  }

  getBackRoute(): string {
    const time = this.event()?.eventtimeid;
    if (!time) return '/upcoming-events';
    return new Date(time.startAt) > new Date() ? '/upcoming-events' : '/past-events';
  }

  initial(name: string | null | undefined): string {
    return (name || '?').charAt(0).toUpperCase();
  }

  private currentJson(): string {
    return JSON.stringify(selectionToLists(this.mySelection(), this.slots()));
  }
}
