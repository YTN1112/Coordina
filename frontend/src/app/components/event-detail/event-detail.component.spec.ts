import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';
import { EventDetailComponent } from './event-detail.component';
import { EventService } from '../../services/event-service';
import { AuthService } from '../../services/auth.service';
import { Event } from '../../models/event';
import { EventAvailability } from '../../models/availability';
import { UserRole } from '../../models/user';

describe('EventDetailComponent', () => {
  let component: EventDetailComponent;
  let fixture: ComponentFixture<EventDetailComponent>;
  let eventService: jasmine.SpyObj<EventService>;
  let activatedRoute: { snapshot: { paramMap: { get: jasmine.Spy } } };

  const organizer = {
    _id: 'u1',
    name: 'John Doe',
    userEmail: 'john@example.com',
    userName: 'johndoe',
    numEvents: '5',
    role: UserRole.ORGANIZER,
  };

  const oldEvent: Event = {
    _id: '1',
    name: 'Test Event',
    eventLink: 'https://example.com/event',
    status: 'scheduled',
    eventtimeid: { startAt: '2024-12-01T10:00:00Z', endAt: '2024-12-01T11:00:00Z' },
    organizerid: organizer,
    participantsid: [],
  };

  const proposedEvent: Event = {
    _id: '2',
    name: 'Planning',
    status: 'proposed',
    organizerid: organizer,
    participantsid: [],
    dates: ['2026-12-10', '2026-12-11'],
    dayStartMinutes: 540,
    dayEndMinutes: 600,
    slotMinutes: 30,
    timezone: 'America/Los_Angeles',
  };

  const availability: EventAvailability = {
    slots: ['2026-12-10T09:00', '2026-12-10T09:30', '2026-12-11T09:00', '2026-12-11T09:30'],
    responses: [
      { user: { _id: 'u2', name: 'Ana' }, optimal: ['2026-12-11T09:30'], couldWork: [] },
      { user: { _id: 'u1', name: 'John Doe' }, optimal: [], couldWork: ['2026-12-11T09:30'] },
    ],
    summary: [],
    best: ['2026-12-11T09:30'],
    totalResponders: 2,
  };

  beforeEach(async () => {
    const eventServiceSpy = jasmine.createSpyObj('EventService', [
      'getEventById',
      'getAvailability',
      'saveAvailability',
      'confirmTime',
    ]);
    activatedRoute = { snapshot: { paramMap: { get: jasmine.createSpy('get').and.returnValue('1') } } };

    await TestBed.configureTestingModule({
      imports: [EventDetailComponent],
      providers: [
        { provide: EventService, useValue: eventServiceSpy },
        { provide: ActivatedRoute, useValue: activatedRoute },
        { provide: AuthService, useValue: { getUserId: () => 'u1' } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EventDetailComponent);
    component = fixture.componentInstance;
    eventService = TestBed.inject(EventService) as jasmine.SpyObj<EventService>;
  });

  it('renders an old event that has a time but no scheduling fields', () => {
    eventService.getEventById.and.returnValue(of(oldEvent));
    fixture.detectChanges();

    expect(eventService.getEventById).toHaveBeenCalledWith('1');
    expect(component.event()?.name).toBe('Test Event');
    expect(component.schedule()).toBeNull();
    expect(eventService.getAvailability).not.toHaveBeenCalled();
    expect(component.confirmedTime()).not.toBeNull();
  });

  it('loads availability for a proposed event and restores the user selection', () => {
    eventService.getEventById.and.returnValue(of(proposedEvent));
    eventService.getAvailability.and.returnValue(of(availability));
    fixture.detectChanges();

    expect(component.slots().length).toBe(4);
    expect(component.mySelection()).toEqual({ '2026-12-11T09:30': 'couldWork' });
    expect(component.isOrganizer()).toBeTrue();
    expect(component.group().best).toEqual(['2026-12-11T09:30']);
    expect(component.selectedSlot()).toBe('2026-12-11T09:30');
  });

  it('logs and reports an error when loading fails', () => {
    const consoleSpy = spyOn(console, 'error');
    const error = new Error('Failed to fetch event');
    eventService.getEventById.and.returnValue(throwError(() => error));
    fixture.detectChanges();

    expect(consoleSpy).toHaveBeenCalledWith('Error fetching event', error);
    expect(component.loadError()).toBeTruthy();
  });

  it('does not load anything without an id', () => {
    activatedRoute.snapshot.paramMap.get.and.returnValue(null);
    component.ngOnInit();
    expect(eventService.getEventById).not.toHaveBeenCalled();
  });

  describe('getBackRoute', () => {
    it('sends events still finding a time to upcoming', () => {
      component.event.set(proposedEvent);
      expect(component.getBackRoute()).toBe('/upcoming-events');
    });

    it('uses the confirmed time otherwise', () => {
      const future = new Date(Date.now() + 86_400_000).toISOString();
      component.event.set({ ...oldEvent, eventtimeid: { startAt: future, endAt: future } });
      expect(component.getBackRoute()).toBe('/upcoming-events');
      component.event.set(oldEvent);
      expect(component.getBackRoute()).toBe('/past-events');
    });
  });
});
