import {
  addDays,
  blockSummary,
  dateLabel,
  repeatLabel,
  groupHours,
  patternOf,
  stillOffered,
  todayIn,
  weekday,
  weeklyBlocks,
} from '@/lib/consultation-hours';

describe('consultation hours', () => {
  test('today is read in the creator’s timezone, not the phone’s', () => {
    // 23:30 in London on 14 December is already 01:30 on the 15th in Johannesburg.
    const at = new Date('2026-12-14T23:30:00Z');

    expect(todayIn('Africa/Johannesburg', at)).toBe('2026-12-15');
    expect(todayIn('Europe/London', at)).toBe('2026-12-14');
  });

  test('days are added across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  test('a date knows its weekday', () => {
    expect(weekday('2026-12-14')).toBe(1);
    expect(dateLabel('2026-12-14')).toBe('Mon 14 Dec');
  });

  test('a block reads as it repeats, or as its one date', () => {
    expect(blockSummary({ date: '2026-12-14', start_time: '09:00', end_time: '17:00', repeats_weekly: true })).toBe(
      'Every Monday, 09:00 to 17:00',
    );
    expect(
      blockSummary({ date: '2026-12-19', start_time: '10:00:00', end_time: '12:30:00', repeats_weekly: false }),
    ).toBe('Sat 19 Dec, 10:00 to 12:30');
  });

  test('the repeat choice names the day it repeats on', () => {
    expect(repeatLabel('2026-12-16')).toBe('Repeat every Wednesday');
  });

  // The server refuses a one-off date that has passed, so an edit drops them.
  test('a passed one-off date is no longer offered; a weekly block still is', () => {
    expect(stillOffered({ date: '2026-12-01', repeats_weekly: false }, '2026-12-15')).toBe(false);
    expect(stillOffered({ date: '2026-12-01', repeats_weekly: true }, '2026-12-15')).toBe(true);
    expect(stillOffered({ date: '2026-12-15', repeats_weekly: false }, '2026-12-15')).toBe(true);
  });

  const weekly = (date: string, start = '09:00', end = '17:00') => ({
    date,
    start_time: start,
    end_time: end,
    repeats_weekly: true,
  });
  // 14 to 20 December 2026 run Monday to Sunday.
  const mon = '2026-12-14';
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];

  test('weekly hours on Monday to Friday read as Weekdays', () => {
    expect(groupHours(days.slice(0, 5).map((d) => weekly(d)))).toEqual([
      { label: 'Weekdays', hours: '09:00 to 17:00', weekly: true },
    ]);
  });

  test('weekly hours on all seven days read as Every day', () => {
    expect(groupHours(days.map((d) => weekly(d)))).toEqual([
      { label: 'Every day', hours: '09:00 to 17:00', weekly: true },
    ]);
  });

  test('other weekly days with the same hours are listed together, in week order', () => {
    expect(groupHours([weekly(days[4]), weekly(mon), weekly(days[2])])).toEqual([
      { label: 'Mon, Wed, Fri', hours: '09:00 to 17:00', weekly: true },
    ]);
    expect(groupHours([weekly(days[5])])).toEqual([{ label: 'Saturdays', hours: '09:00 to 17:00', weekly: true }]);
  });

  test('different hours stay apart, and one-off dates come after the weekly ones by date', () => {
    expect(
      groupHours([
        { date: '2026-12-24', start_time: '10:00', end_time: '12:00', repeats_weekly: false },
        weekly(mon, '08:00', '12:00'),
        { date: '2026-12-19', start_time: '10:00', end_time: '12:00', repeats_weekly: false },
        weekly(days[1]),
      ]),
    ).toEqual([
      { label: 'Mondays', hours: '08:00 to 12:00', weekly: true },
      { label: 'Tuesdays', hours: '09:00 to 17:00', weekly: true },
      { label: 'Sat 19 Dec', hours: '10:00 to 12:00', weekly: false },
      { label: 'Thu 24 Dec', hours: '10:00 to 12:00', weekly: false },
    ]);
  });

  test('a shortcut makes one weekly block per day, from the next of each day', () => {
    // From Wednesday 16 December, Monday and Tuesday are next week's.
    expect(weeklyBlocks('weekdays', '2026-12-16', '08:00', '16:00')).toEqual([
      { date: '2026-12-21', start_time: '08:00', end_time: '16:00', repeats_weekly: true },
      { date: '2026-12-22', start_time: '08:00', end_time: '16:00', repeats_weekly: true },
      { date: '2026-12-16', start_time: '08:00', end_time: '16:00', repeats_weekly: true },
      { date: '2026-12-17', start_time: '08:00', end_time: '16:00', repeats_weekly: true },
      { date: '2026-12-18', start_time: '08:00', end_time: '16:00', repeats_weekly: true },
    ]);
    expect(weeklyBlocks('everyday', '2026-12-16', '09:00', '17:00')).toHaveLength(7);
  });

  test('saved hours that match a shortcut are recognised, so an edit opens on it', () => {
    expect(patternOf(days.slice(0, 5).map((d) => weekly(d, '08:00', '16:00')))).toEqual({
      pattern: 'weekdays',
      start_time: '08:00',
      end_time: '16:00',
    });
    expect(patternOf(days.map((d) => weekly(d)))).toEqual({
      pattern: 'everyday',
      start_time: '09:00',
      end_time: '17:00',
    });
    expect(patternOf([weekly(mon), weekly(days[1])])).toBeNull();
    expect(patternOf([...days.slice(0, 4).map((d) => weekly(d)), weekly(days[4], '10:00', '17:00')])).toBeNull();
  });
});
