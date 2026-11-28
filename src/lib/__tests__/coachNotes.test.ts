import { describe, it, expect } from 'vitest';
import { restDayWork, liftDayNote, restDayNote } from '../coachNotes';
import { MAINTENANCE_WEEKS } from '../../constants/maintenancePlan';
import type { Day } from '../../types';

const day = (over: Partial<Day>): Day =>
  ({ d: 'thu', date: '2026-12-03', type: 'REST', title: 'Rest', ...over }) as Day;

describe('restDayWork', () => {
  it('reads a gym leg day as work, not a day off', () => {
    expect(restDayWork(day({ title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs' })))
      .toEqual({ tag: 'Gym', headline: 'Legs' });
  });

  it('reads the travel circuit as work even with no gym template', () => {
    expect(restDayWork(day({ title: 'Legs + mobility (travel circuit)' })))
      .toEqual({ tag: 'Circuit', headline: 'Legs' });
  });

  it('leaves a genuine day off alone', () => {
    expect(restDayWork(day({ title: 'Rest' }))).toBeNull();
    expect(restDayWork(day({ title: 'Rest or surf' }))).toBeNull();
    expect(restDayWork(day({ title: 'Rest · travel home' }))).toBeNull();
    expect(restDayWork(day({ title: 'Rest · block review' }))).toBeNull();
    expect(restDayWork(undefined)).toBeNull();
  });

  it('never claims work on a running day', () => {
    expect(restDayWork(day({ type: 'EASY', title: 'Easy 6 km' }))).toBeNull();
  });
});

describe('liftDayNote', () => {
  it('prefers the day’s own authored notes', () => {
    const d = day({ title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: 'Full sets, RPE 7.' });
    expect(liftDayNote(d)).toBe('Full sets, RPE 7.');
  });

  it('falls back to a leg-day line, never rest copy', () => {
    const note = liftDayNote(day({ title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs' }));
    expect(note).not.toBe(restDayNote());
    expect(note).toMatch(/leg day/i);
  });
});

describe('the authored block’s rest days', () => {
  it('shows gym or circuit copy on every Thursday and rest copy on every weekend', () => {
    for (const w of MAINTENANCE_WEEKS) {
      const thu = w.days.find((d) => d.d === 'thu')!;
      expect(restDayWork(thu), `${w.id} thu`).not.toBeNull();
      for (const d of w.days.filter((x) => x.d === 'sat' || x.d === 'sun')) {
        expect(restDayWork(d), `${w.id} ${d.d}`).toBeNull();
      }
    }
  });

  it('keeps the two genuine midweek days off as rest', () => {
    const offDays = MAINTENANCE_WEEKS.flatMap((w) =>
      w.days.filter((d) => d.type === 'REST' && d.d !== 'thu' && d.d !== 'sat' && d.d !== 'sun'),
    );
    expect(offDays.map((d) => d.title)).toEqual(['Rest or surf', 'Rest · travel home']);
    for (const d of offDays) expect(restDayWork(d), d.title).toBeNull();
  });
});
