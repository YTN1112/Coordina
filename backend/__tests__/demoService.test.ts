import {
  DEMO_PERSONAS,
  demoAvailability,
  demoSchedule,
  guestDisplayName,
  nextWeekdays,
  todayInTimezone,
} from '../Services/demoService';
import { computeSummary, generateSlots } from '../Services/availabilityService';

describe('nextWeekdays', () => {
  it('skips the weekend', () => {
    // 2026-12-04 is a Friday.
    expect(nextWeekdays('2026-12-04', 5)).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11',
    ]);
  });
  it('starts the day after today and crosses month and year ends', () => {
    expect(nextWeekdays('2026-12-30', 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-04']);
  });
});

describe('todayInTimezone', () => {
  it('uses the wall clock of the given zone', () => {
    const instant = new Date('2026-12-05T03:00:00Z'); // still Dec 4 in Los Angeles
    expect(todayInTimezone('America/Los_Angeles', instant)).toBe('2026-12-04');
    expect(todayInTimezone('Asia/Tokyo', instant)).toBe('2026-12-05');
  });
});

describe('demo availability', () => {
  const schedule = demoSchedule('America/Los_Angeles', new Date('2026-12-04T18:00:00Z'));
  const slots = generateSlots(schedule);
  const byPersona = demoAvailability(schedule.dates);

  it('covers five weekdays of 9:00–17:00 in 30-minute slots', () => {
    expect(schedule.dates).toHaveLength(5);
    expect(slots).toHaveLength(5 * 16);
  });

  it('gives every persona valid, non-overlapping slots', () => {
    const known = new Set(slots);
    for (const p of DEMO_PERSONAS) {
      const { optimal, couldWork } = byPersona[p.key];
      expect(optimal.length + couldWork.length).toBeGreaterThan(0);
      for (const s of [...optimal, ...couldWork]) expect(known.has(s)).toBe(true);
      expect(optimal.filter((s) => couldWork.includes(s))).toEqual([]);
    }
  });

  it('produces one clear best block that everyone can attend (day 3, 10:30–12:00)', () => {
    const responses = DEMO_PERSONAS.map((p) => ({ userId: p.key, ...byPersona[p.key] }));
    const { summary, best } = computeSummary(slots, responses);
    const day3 = schedule.dates[2];
    expect(best).toEqual([`${day3}T10:30`, `${day3}T11:00`, `${day3}T11:30`]);
    const top = summary.find((s) => s.slot === best[0])!;
    expect(top.canAttend).toBe(5);
    expect(top.optimal).toHaveLength(3);
  });

  it('lets a visitor\'s own vote change the best time', () => {
    const day3 = schedule.dates[2];
    const responses = [
      ...DEMO_PERSONAS.map((p) => ({ userId: p.key, ...byPersona[p.key] })),
      { userId: 'guest', optimal: [`${day3}T11:00`], couldWork: [] },
    ];
    expect(computeSummary(slots, responses).best).toEqual([`${day3}T11:00`]);
  });
});

describe('guestDisplayName', () => {
  it('uses a trimmed, single-spaced name when one is given', () => {
    expect(guestDisplayName('  Ana   Ruiz ', 'abcdef1234')).toBe('Ana Ruiz');
  });

  it('removes control characters and caps the length at 40', () => {
    expect(guestDisplayName('Bo' + String.fromCharCode(0) + 'b' + String.fromCharCode(10), 'abcdef1234')).toBe('Bob');
    expect(guestDisplayName('x'.repeat(100), 'abcdef1234')).toHaveLength(40);
  });

  it('falls back to "Guest XXXX" for a missing, blank or non-string name', () => {
    for (const name of [undefined, '', '   ', 42, { first: 'A' }]) {
      expect(guestDisplayName(name, 'abcdef1234')).toBe('Guest ABCD');
    }
  });
});
