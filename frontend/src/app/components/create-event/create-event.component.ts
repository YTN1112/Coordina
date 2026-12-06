import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { EventService } from '../../services/event-service';
import { AuthService } from '../../services/auth.service';
import { CreateEventRequest } from '../../models/event';
import {
  MINUTES_PER_DAY,
  browserTimeZone,
  formatDate,
  formatMinutes,
  pad2,
  sortedDates,
  todayIso,
} from '../../services/slots';
import { apiErrorMessage } from '../../services/api-error';

export const MAX_DATES = 14;
const SLOT_LENGTHS = [15, 30, 60] as const;

interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
  past: boolean;
  today: boolean;
}

/** `/create`: propose candidate days and a daily time window for a new event. */
@Component({
  selector: 'app-create-event',
  standalone: true,
  imports: [ReactiveFormsModule, RouterModule],
  templateUrl: './create-event.component.html',
  styleUrl: './create-event.component.css',
})
export class CreateEventComponent {
  private readonly fb = inject(FormBuilder);
  private readonly eventService = inject(EventService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly maxDates = MAX_DATES;
  readonly slotLengths = SLOT_LENGTHS;
  readonly timeZone = browserTimeZone();
  readonly weekdays = [0, 1, 2, 3, 4, 5, 6].map((i) =>
    // 2023-01-01 was a Sunday.
    formatDate(`2023-01-0${i + 1}`, { weekday: 'narrow' }),
  );
  readonly startOptions = timeOptions(0, MINUTES_PER_DAY - 15);
  readonly endOptions = timeOptions(15, MINUTES_PER_DAY);

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    description: ['', Validators.maxLength(1000)],
    location: ['', Validators.maxLength(200)],
    eventLink: ['', Validators.maxLength(500)],
    dayStartMinutes: [9 * 60],
    dayEndMinutes: [17 * 60],
    slotMinutes: [30],
  });
  private readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly dates = signal<string[]>([]);
  readonly submitted = signal(false);
  readonly submitting = signal(false);
  readonly apiError = signal<string | null>(null);
  readonly limitHit = signal(false);

  // ----- Mini calendar -----
  private readonly today = todayIso();
  readonly month = signal(this.today.slice(0, 7)); // `YYYY-MM`
  readonly monthLabel = computed(() => formatDate(`${this.month()}-01`, { month: 'long', year: 'numeric' }));
  readonly canGoBack = computed(() => this.month() > this.today.slice(0, 7));
  readonly weeks = computed(() => buildMonth(this.month(), this.today));
  private readonly selectedSet = computed(() => new Set(this.dates()));
  private drag: { pointerId: number; add: boolean } | null = null;

  // ----- Validation -----
  readonly datesError = computed(() => (this.dates().length ? null : 'Pick at least one day.'));
  readonly windowError = computed(() => {
    const v = this.values();
    const start = Number(v.dayStartMinutes);
    const end = Number(v.dayEndMinutes);
    const slot = Number(v.slotMinutes);
    if (end <= start) return 'The end time must be after the start time.';
    if ((end - start) % slot !== 0) return `The time window must divide into ${slot}-minute slots.`;
    return null;
  });
  readonly slotsPerDay = computed(() => {
    const v = this.values();
    return this.windowError() ? 0 : (Number(v.dayEndMinutes) - Number(v.dayStartMinutes)) / Number(v.slotMinutes);
  });

  isSelected(iso: string): boolean {
    return this.selectedSet().has(iso);
  }

  shiftMonth(delta: number): void {
    const [y, m] = this.month().split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    this.month.set(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`);
  }

  // Press on a day and drag across others to add (or remove) several at once.
  onCalendarPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const day = this.dayFrom(event);
    if (!day) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.drag = { pointerId: event.pointerId, add: !this.isSelected(day) };
    this.limitHit.set(false);
    this.setDate(day, this.drag.add);
  }

  onCalendarPointerMove(event: PointerEvent): void {
    if (!this.drag || event.pointerId !== this.drag.pointerId) return;
    const day = this.dayFrom(event);
    if (day) this.setDate(day, this.drag.add);
  }

  onCalendarPointerUp(event: PointerEvent): void {
    if (this.drag?.pointerId === event.pointerId) this.drag = null;
  }

  /** Keyboard activation (Enter/Space) arrives as a click with `detail === 0`. */
  onDayKeyboardClick(event: MouseEvent, iso: string): void {
    if (event.detail !== 0) return;
    this.limitHit.set(false);
    this.setDate(iso, !this.isSelected(iso));
  }

  removeDate(iso: string): void {
    this.limitHit.set(false);
    this.setDate(iso, false);
  }

  chipLabel(iso: string): string {
    return formatDate(iso, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  submit(): void {
    this.submitted.set(true);
    this.apiError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.datesError() || this.windowError() || this.submitting()) return;

    const userId = this.auth.getUserId();
    if (!userId) {
      this.apiError.set('We could not identify your account yet. Please wait a moment or sign in again.');
      return;
    }

    const v = this.form.getRawValue();
    const request: CreateEventRequest = {
      name: v.name.trim(),
      description: v.description.trim() || undefined,
      location: v.location.trim() || undefined,
      eventLink: v.eventLink.trim() || undefined,
      dates: sortedDates(this.dates()),
      // The API needs numbers; form controls can hand back strings.
      dayStartMinutes: Number(v.dayStartMinutes),
      dayEndMinutes: Number(v.dayEndMinutes),
      slotMinutes: Number(v.slotMinutes),
      timezone: this.timeZone,
    };

    this.submitting.set(true);
    this.eventService.createEvent(request, userId).subscribe({
      next: (event) => this.router.navigate(['/event', event._id]),
      error: (err) => {
        this.apiError.set(apiErrorMessage(err, 'Could not create the event. Please try again.'));
        this.submitting.set(false);
      },
    });
  }

  private setDate(iso: string, add: boolean): void {
    if (iso < this.today) return;
    const has = this.isSelected(iso);
    if (add && !has) {
      if (this.dates().length >= MAX_DATES) {
        this.limitHit.set(true);
        return;
      }
      this.dates.update((d) => sortedDates([...d, iso]));
    } else if (!add && has) {
      this.dates.update((d) => d.filter((x) => x !== iso));
    }
  }

  private dayFrom(event: PointerEvent): string | null {
    const el = document.elementFromPoint(event.clientX, event.clientY);
    const btn = el instanceof HTMLElement ? el.closest<HTMLElement>('[data-iso]') : null;
    return btn && !btn.hasAttribute('disabled') ? (btn.dataset['iso'] ?? null) : null;
  }
}

function timeOptions(from: number, to: number): { value: number; label: string }[] {
  const options: { value: number; label: string }[] = [];
  for (let m = from; m <= to; m += 15) {
    options.push({ value: m, label: m === MINUTES_PER_DAY ? `${formatMinutes(m)} (midnight)` : formatMinutes(m) });
  }
  return options;
}

/** Six weeks starting on the Sunday on or before the 1st of `month` (`YYYY-MM`). */
function buildMonth(month: string, today: string): CalendarDay[][] {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const start = Date.UTC(y, m - 1, 1 - first.getUTCDay());
  const weeks: CalendarDay[][] = [];
  for (let w = 0; w < 6; w++) {
    const week: CalendarDay[] = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start + (w * 7 + d) * 86_400_000);
      const iso = date.toISOString().slice(0, 10);
      week.push({
        iso,
        day: date.getUTCDate(),
        inMonth: date.getUTCMonth() === m - 1,
        past: iso < today,
        today: iso === today,
      });
    }
    weeks.push(week);
  }
  return weeks;
}
