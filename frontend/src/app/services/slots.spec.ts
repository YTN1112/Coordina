import { AvailabilityResponse } from '../models/availability';
import {
  generateSlotKeys,
  instantToSlotKey,
  selectionFromLists,
  selectionToLists,
  slotRangeToIso,
  summarize,
} from './slots';

describe('slots', () => {
  const layout = { dates: ['2026-12-11', '2026-12-10'], dayStartMinutes: 540, dayEndMinutes: 600, slotMinutes: 30 };

  it('generates keys day by day in ascending date order', () => {
    expect(generateSlotKeys(layout)).toEqual([
      '2026-12-10T09:00',
      '2026-12-10T09:30',
      '2026-12-11T09:00',
      '2026-12-11T09:30',
    ]);
  });

  it('converts wall-clock slots in the event timezone to instants', () => {
    expect(slotRangeToIso('2026-12-10T09:30', 60, 'America/Los_Angeles')).toEqual({
      startAt: '2026-12-10T17:30:00.000Z',
      endAt: '2026-12-10T18:30:00.000Z',
    });
    expect(slotRangeToIso('2026-07-10T09:30', 30, 'America/Los_Angeles').startAt).toBe('2026-07-10T16:30:00.000Z');
    expect(slotRangeToIso('2026-12-10T09:00', 30, 'Asia/Kolkata').startAt).toBe('2026-12-10T03:30:00.000Z');
    expect(instantToSlotKey('2026-12-10T17:30:00.000Z', 'America/Los_Angeles')).toBe('2026-12-10T09:30');
  });

  it('round-trips selections through the API lists', () => {
    const selection = selectionFromLists(['2026-12-10T09:00'], ['2026-12-11T09:30']);
    expect(selectionToLists(selection, generateSlotKeys(layout))).toEqual({
      optimal: ['2026-12-10T09:00'],
      couldWork: ['2026-12-11T09:30'],
    });
  });

  it('ranks best slots by attendance, then by optimal votes', () => {
    const responses: AvailabilityResponse[] = [
      { user: { _id: 'a', name: 'A' }, optimal: ['2026-12-10T09:00'], couldWork: ['2026-12-10T09:30'] },
      { user: { _id: 'b', name: 'B' }, optimal: ['2026-12-10T09:00', '2026-12-10T09:30'], couldWork: [] },
      { user: { _id: 'c', name: null }, optimal: [], couldWork: [] },
    ];
    const group = summarize(generateSlotKeys(layout), responses);
    expect(group.best).toEqual(['2026-12-10T09:00']);
    expect(group.totalResponders).toBe(3);
    expect(summarize(generateSlotKeys(layout), []).best).toEqual([]);
  });
});
