import {
  computeSummary,
  generateSlots,
  isObjectIdString,
  isValidDateString,
  isValidTimezone,
  rankSlots,
  validateAvailabilityInput,
  validateSchedulingInput,
  SlotSummary,
} from '../Services/availabilityService';

describe('availabilityService', () => {
  describe('generateSlots', () => {
    it('generates keys for each date in order, end exclusive', () => {
      expect(
        generateSlots({
          dates: ['2026-12-10'],
          dayStartMinutes: 540,
          dayEndMinutes: 660,
          slotMinutes: 30,
          timezone: 'UTC',
        })
      ).toEqual(['2026-12-10T09:00', '2026-12-10T09:30', '2026-12-10T10:00', '2026-12-10T10:30']);
    });

    it('sorts dates ascending and puts all of one day before the next', () => {
      const slots = generateSlots({
        dates: ['2026-12-11', '2026-12-09', '2026-12-10'],
        dayStartMinutes: 0,
        dayEndMinutes: 60,
        slotMinutes: 60,
      });
      expect(slots).toEqual(['2026-12-09T00:00', '2026-12-10T00:00', '2026-12-11T00:00']);
    });

    it('pads hours and minutes, including 15-minute steps', () => {
      expect(
        generateSlots({ dates: ['2026-01-05'], dayStartMinutes: 45, dayEndMinutes: 90, slotMinutes: 15 })
      ).toEqual(['2026-01-05T00:45', '2026-01-05T01:00', '2026-01-05T01:15']);
    });

    it('handles a window ending at midnight (1440)', () => {
      const slots = generateSlots({
        dates: ['2026-12-31'],
        dayStartMinutes: 1380,
        dayEndMinutes: 1440,
        slotMinutes: 30,
      });
      expect(slots).toEqual(['2026-12-31T23:00', '2026-12-31T23:30']);
    });

    it('covers a whole day with 96 fifteen-minute slots', () => {
      const slots = generateSlots({ dates: ['2026-12-10'], dayStartMinutes: 0, dayEndMinutes: 1440, slotMinutes: 15 });
      expect(slots).toHaveLength(96);
      expect(slots[0]).toBe('2026-12-10T00:00');
      expect(slots[95]).toBe('2026-12-10T23:45');
    });

    it('defaults slotMinutes to 30 when missing', () => {
      expect(generateSlots({ dates: ['2026-12-10'], dayStartMinutes: 540, dayEndMinutes: 600 })).toEqual([
        '2026-12-10T09:00',
        '2026-12-10T09:30',
      ]);
    });

    it('ignores duplicate dates', () => {
      expect(
        generateSlots({ dates: ['2026-12-10', '2026-12-10'], dayStartMinutes: 540, dayEndMinutes: 600, slotMinutes: 60 })
      ).toEqual(['2026-12-10T09:00']);
    });

    it('returns [] for old events without scheduling fields', () => {
      expect(generateSlots({})).toEqual([]);
      expect(generateSlots(null)).toEqual([]);
      expect(generateSlots(undefined)).toEqual([]);
      expect(generateSlots({ dates: [], dayStartMinutes: 0, dayEndMinutes: 60 })).toEqual([]);
      expect(generateSlots({ dates: ['2026-12-10'] })).toEqual([]);
    });

    it('returns [] instead of looping forever on a bad slot length', () => {
      expect(generateSlots({ dates: ['2026-12-10'], dayStartMinutes: 0, dayEndMinutes: 60, slotMinutes: 0 })).toEqual([]);
      expect(generateSlots({ dates: ['2026-12-10'], dayStartMinutes: 0, dayEndMinutes: 60, slotMinutes: -15 })).toEqual([]);
    });

    it('returns [] when end <= start', () => {
      expect(generateSlots({ dates: ['2026-12-10'], dayStartMinutes: 600, dayEndMinutes: 600, slotMinutes: 30 })).toEqual([]);
    });
  });

  describe('small validators', () => {
    it('isValidDateString accepts real dates only', () => {
      expect(isValidDateString('2026-12-10')).toBe(true);
      expect(isValidDateString('2028-02-29')).toBe(true);
      expect(isValidDateString('2026-02-29')).toBe(false);
      expect(isValidDateString('2026-13-01')).toBe(false);
      expect(isValidDateString('2026-1-01')).toBe(false);
      expect(isValidDateString('2026-12-10T00:00')).toBe(false);
      expect(isValidDateString(20261210)).toBe(false);
    });

    it('isValidTimezone accepts IANA names and rejects junk', () => {
      expect(isValidTimezone('America/Los_Angeles')).toBe(true);
      expect(isValidTimezone('Europe/Berlin')).toBe(true);
      expect(isValidTimezone('UTC')).toBe(true);
      expect(isValidTimezone('Mars/Olympus_Mons')).toBe(false);
      expect(isValidTimezone('')).toBe(false);
      expect(isValidTimezone('+05:00')).toBe(false);
      expect(isValidTimezone(undefined)).toBe(false);
    });

    it('isObjectIdString accepts 24 hex characters only', () => {
      expect(isObjectIdString('507f1f77bcf86cd799439011')).toBe(true);
      expect(isObjectIdString('507F1F77BCF86CD799439011')).toBe(true);
      expect(isObjectIdString('123')).toBe(false);
      expect(isObjectIdString('aaaaaaaaaaaa')).toBe(false); // 12 chars: valid for Mongo, not for the API
      expect(isObjectIdString('zzzzzzzzzzzzzzzzzzzzzzzz')).toBe(false);
      expect(isObjectIdString(undefined)).toBe(false);
      expect(isObjectIdString({})).toBe(false);
    });
  });

  describe('validateSchedulingInput', () => {
    const valid = {
      dates: ['2026-12-11', '2026-12-10'],
      dayStartMinutes: 540,
      dayEndMinutes: 1020,
      slotMinutes: 30,
      timezone: 'America/Los_Angeles',
    };
    const fail = (overrides: Record<string, unknown>) => {
      const r = validateSchedulingInput({ ...valid, ...overrides });
      if (r.ok) throw new Error('expected validation to fail');
      return r.message;
    };

    it('accepts valid input, sorting dates', () => {
      expect(validateSchedulingInput(valid)).toEqual({
        ok: true,
        value: { ...valid, dates: ['2026-12-10', '2026-12-11'] },
      });
    });

    it('does not mutate the input dates array', () => {
      const dates = ['2026-12-11', '2026-12-10'];
      validateSchedulingInput({ ...valid, dates });
      expect(dates).toEqual(['2026-12-11', '2026-12-10']);
    });

    it('defaults slotMinutes to 30', () => {
      const { slotMinutes, ...rest } = valid;
      const r = validateSchedulingInput(rest);
      expect(r.ok && r.value.slotMinutes).toBe(30);
      const r2 = validateSchedulingInput({ ...rest, slotMinutes: null });
      expect(r2.ok && r2.value.slotMinutes).toBe(30);
    });

    it('accepts boundary values', () => {
      expect(validateSchedulingInput({ ...valid, dayStartMinutes: 0, dayEndMinutes: 1440, slotMinutes: 60 }).ok).toBe(true);
      expect(validateSchedulingInput({ ...valid, dayStartMinutes: 1425, dayEndMinutes: 1440, slotMinutes: 15 }).ok).toBe(true);
      const fourteen = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
      expect(validateSchedulingInput({ ...valid, dates: fourteen }).ok).toBe(true);
    });

    it('rejects empty or missing input', () => {
      expect(validateSchedulingInput(undefined)).toEqual({
        ok: false,
        message: 'dates must be an array of YYYY-MM-DD strings',
      });
      expect(validateSchedulingInput({}).ok).toBe(false);
    });

    it('rejects bad dates', () => {
      expect(fail({ dates: '2026-12-10' })).toBe('dates must be an array of YYYY-MM-DD strings');
      expect(fail({ dates: [] })).toBe('dates must contain between 1 and 14 days');
      const fifteen = Array.from({ length: 15 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
      expect(fail({ dates: fifteen })).toBe('dates must contain between 1 and 14 days');
      expect(fail({ dates: ['2026-02-30'] })).toBe('Invalid date: 2026-02-30 (expected YYYY-MM-DD)');
      expect(fail({ dates: ['12/10/2026'] })).toMatch(/^Invalid date/);
      expect(fail({ dates: [20261210] })).toMatch(/^Invalid date/);
      expect(fail({ dates: ['2026-12-10', '2026-12-10'] })).toBe('dates must not contain duplicates');
    });

    it('rejects bad start/end minutes', () => {
      expect(fail({ dayStartMinutes: -1 })).toBe('dayStartMinutes must be an integer from 0 to 1439');
      expect(fail({ dayStartMinutes: 1440, dayEndMinutes: 1440 })).toMatch(/^dayStartMinutes/);
      expect(fail({ dayStartMinutes: '540' })).toMatch(/^dayStartMinutes/);
      expect(fail({ dayStartMinutes: 540.5 })).toMatch(/^dayStartMinutes/);
      expect(fail({ dayStartMinutes: undefined })).toMatch(/^dayStartMinutes/);
      expect(fail({ dayEndMinutes: 540 })).toBe(
        'dayEndMinutes must be an integer greater than dayStartMinutes and at most 1440'
      );
      expect(fail({ dayEndMinutes: 500 })).toMatch(/^dayEndMinutes/);
      expect(fail({ dayEndMinutes: 1441 })).toMatch(/^dayEndMinutes/);
      expect(fail({ dayEndMinutes: undefined })).toMatch(/^dayEndMinutes/);
    });

    it('rejects bad slot lengths', () => {
      expect(fail({ slotMinutes: 20 })).toBe('slotMinutes must be one of 15, 30, 60');
      expect(fail({ slotMinutes: '30' })).toBe('slotMinutes must be one of 15, 30, 60');
      expect(fail({ dayStartMinutes: 540, dayEndMinutes: 555, slotMinutes: 30 })).toBe(
        'The time window (dayEndMinutes - dayStartMinutes) must be a multiple of slotMinutes'
      );
      expect(fail({ dayStartMinutes: 540, dayEndMinutes: 570, slotMinutes: 60 })).toMatch(/multiple of slotMinutes/);
    });

    it('rejects bad time zones', () => {
      expect(fail({ timezone: undefined })).toBe('timezone must be a valid IANA time zone name');
      expect(fail({ timezone: 'Not/AZone' })).toBe('timezone must be a valid IANA time zone name');
      expect(fail({ timezone: 42 })).toBe('timezone must be a valid IANA time zone name');
    });
  });

  describe('validateAvailabilityInput', () => {
    const slots = ['2026-12-10T09:00', '2026-12-10T09:30', '2026-12-10T10:00', '2026-12-11T09:00'];

    it('accepts valid lists and returns them in slot order, de-duplicated', () => {
      expect(
        validateAvailabilityInput(
          slots,
          ['2026-12-11T09:00', '2026-12-10T09:00', '2026-12-10T09:00'],
          ['2026-12-10T10:00']
        )
      ).toEqual({
        ok: true,
        value: { optimal: ['2026-12-10T09:00', '2026-12-11T09:00'], couldWork: ['2026-12-10T10:00'] },
      });
    });

    it('treats missing lists as empty', () => {
      expect(validateAvailabilityInput(slots, undefined, null)).toEqual({
        ok: true,
        value: { optimal: [], couldWork: [] },
      });
      expect(validateAvailabilityInput(slots, [], [])).toEqual({ ok: true, value: { optimal: [], couldWork: [] } });
    });

    it('rejects non-array or non-string lists', () => {
      expect(validateAvailabilityInput(slots, 'x', [])).toEqual({
        ok: false,
        message: 'optimal must be an array of slot keys',
      });
      expect(validateAvailabilityInput(slots, [], [1])).toEqual({
        ok: false,
        message: 'couldWork must be an array of slot keys',
      });
      expect(validateAvailabilityInput(slots, {}, [])).toEqual({
        ok: false,
        message: 'optimal must be an array of slot keys',
      });
    });

    it('rejects unknown slot keys in either list', () => {
      expect(validateAvailabilityInput(slots, ['2026-12-10T08:30'], [])).toEqual({
        ok: false,
        message: 'Unknown slot key: 2026-12-10T08:30',
      });
      expect(validateAvailabilityInput(slots, [], ['2026-12-10T09:15'])).toEqual({
        ok: false,
        message: 'Unknown slot key: 2026-12-10T09:15',
      });
    });

    it('rejects a key present in both lists', () => {
      expect(validateAvailabilityInput(slots, ['2026-12-10T09:30'], ['2026-12-10T09:30'])).toEqual({
        ok: false,
        message: 'Slot key is in both optimal and couldWork: 2026-12-10T09:30',
      });
    });

    it('rejects every key when the event has no slots', () => {
      expect(validateAvailabilityInput([], ['2026-12-10T09:00'], []).ok).toBe(false);
      expect(validateAvailabilityInput([], [], []).ok).toBe(true);
    });
  });

  describe('computeSummary', () => {
    const slots = ['d1T09:00', 'd1T09:30', 'd1T10:00', 'd1T10:30'];

    it('returns one zeroed entry per slot and no best when nobody responded', () => {
      const { summary, best } = computeSummary(slots, []);
      expect(summary).toEqual(slots.map((slot) => ({ slot, optimal: [], couldWork: [], canAttend: 0 })));
      expect(best).toEqual([]);
    });

    it('returns no best when responders marked nothing', () => {
      const { best } = computeSummary(slots, [{ userId: 'a', optimal: [], couldWork: [] }]);
      expect(best).toEqual([]);
    });

    it('returns empty summary and best for an event without slots', () => {
      expect(computeSummary([], [{ userId: 'a', optimal: ['x'], couldWork: [] }])).toEqual({
        summary: [],
        best: [],
      });
    });

    it('counts users per level and keeps slot order', () => {
      const { summary } = computeSummary(slots, [
        { userId: 'a', optimal: ['d1T09:00', 'd1T09:30'], couldWork: ['d1T10:00'] },
        { userId: 'b', optimal: ['d1T09:30'], couldWork: ['d1T09:00'] },
      ]);
      expect(summary).toEqual([
        { slot: 'd1T09:00', optimal: ['a'], couldWork: ['b'], canAttend: 2 },
        { slot: 'd1T09:30', optimal: ['a', 'b'], couldWork: [], canAttend: 2 },
        { slot: 'd1T10:00', optimal: [], couldWork: ['a'], canAttend: 1 },
        { slot: 'd1T10:30', optimal: [], couldWork: [], canAttend: 0 },
      ]);
    });

    it('ranks by canAttend first, even over more optimal votes', () => {
      const { best } = computeSummary(slots, [
        { userId: 'a', optimal: ['d1T09:00'], couldWork: ['d1T10:00'] },
        { userId: 'b', optimal: ['d1T09:00'], couldWork: ['d1T10:00'] },
        { userId: 'c', optimal: [], couldWork: ['d1T10:00'] },
      ]);
      // 09:00 has 2 optimal, 10:00 has 3 couldWork: more people can attend 10:00.
      expect(best).toEqual(['d1T10:00']);
    });

    it('breaks canAttend ties by optimal count', () => {
      const { best } = computeSummary(slots, [
        { userId: 'a', optimal: ['d1T09:00'], couldWork: ['d1T09:30'] },
        { userId: 'b', optimal: ['d1T09:30'], couldWork: ['d1T09:00'] },
        { userId: 'c', optimal: ['d1T09:30'], couldWork: ['d1T09:00'] },
      ]);
      // Both have canAttend 3; 09:30 has 2 optimal vs 1.
      expect(best).toEqual(['d1T09:30']);
    });

    it('returns every slot fully tied for first, in slot order', () => {
      const { best } = computeSummary(slots, [
        { userId: 'a', optimal: ['d1T10:30', 'd1T09:00'], couldWork: ['d1T10:00'] },
        { userId: 'b', optimal: ['d1T09:00', 'd1T10:30'], couldWork: [] },
      ]);
      expect(best).toEqual(['d1T09:00', 'd1T10:30']);
    });

    it('treats a single couldWork vote as enough for best', () => {
      expect(computeSummary(slots, [{ userId: 'a', optimal: [], couldWork: ['d1T10:30'] }]).best).toEqual([
        'd1T10:30',
      ]);
    });

    it('ignores unknown keys, duplicates, and counts a key in both lists as optimal', () => {
      const { summary } = computeSummary(slots, [
        { userId: 'a', optimal: ['d1T09:00', 'd1T09:00', 'stale'], couldWork: ['d1T09:00', 'other'] },
      ]);
      expect(summary[0]).toEqual({ slot: 'd1T09:00', optimal: ['a'], couldWork: [], canAttend: 1 });
      expect(summary.reduce((n, s) => n + s.canAttend, 0)).toBe(1);
    });

    it('stringifies user ids', () => {
      const id = { toString: () => '507f1f77bcf86cd799439011' } as unknown as string;
      const { summary } = computeSummary(slots, [{ userId: id, optimal: ['d1T09:00'], couldWork: [] }]);
      expect(summary[0].optimal).toEqual(['507f1f77bcf86cd799439011']);
    });
  });

  describe('rankSlots', () => {
    const s = (slot: string, o: number, c: number): SlotSummary => ({
      slot,
      optimal: Array.from({ length: o }, (_, i) => `o${i}`),
      couldWork: Array.from({ length: c }, (_, i) => `c${i}`),
      canAttend: o + c,
    });

    it('orders by canAttend desc, optimal desc, then original order', () => {
      const ranked = rankSlots([s('a', 0, 0), s('b', 1, 2), s('c', 3, 0), s('d', 2, 1), s('e', 0, 1)]);
      expect(ranked.map((x) => x.slot)).toEqual(['c', 'd', 'b', 'e', 'a']);
    });

    it('does not mutate its input and handles empty input', () => {
      const input = [s('a', 0, 0), s('b', 1, 0)];
      rankSlots(input);
      expect(input.map((x) => x.slot)).toEqual(['a', 'b']);
      expect(rankSlots([])).toEqual([]);
    });
  });
});
