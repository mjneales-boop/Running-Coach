import { describe, it, expect } from 'vitest';
import { MAINTENANCE_WEEKS, MAINTENANCE_PHASES } from '../maintenancePlan';
import { weeksSchema } from '../../../lib/planSchema';
import type { DayAbbr } from '../../types';

const DAY_ORDER: DayAbbr[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Weeks whose Thursday is a real gym session; m4/m5 are the coast trip. */
const GYM_WEEK_IDS = ['m1', 'm2', 'm3', 'm6', 'm7', 'm8'];
const TRAVEL_WEEK_IDS = ['m4', 'm5'];

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

describe('MAINTENANCE_WEEKS', () => {
  // The schema is the same gate the generator's output passes through, so a
  // hand-authored block that fails it would also be rejected on write.
  it('passes the zod week schema', () => {
    const parsed = weeksSchema.safeParse(MAINTENANCE_WEEKS);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues[0])).toBe(true);
  });

  it('is 8 weeks, m1–m8, spanning 30 Nov 2026 → 24 Jan 2027', () => {
    expect(MAINTENANCE_WEEKS).toHaveLength(8);
    expect(MAINTENANCE_WEEKS.map((w) => w.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
    expect(MAINTENANCE_WEEKS[0].dateStart).toBe('2026-11-30');
    expect(MAINTENANCE_WEEKS[7].dateEnd).toBe('2027-01-24');
  });

  it('has 7 days per week, mon→sun, every date inside the week range', () => {
    for (const w of MAINTENANCE_WEEKS) {
      expect(w.days, w.id).toHaveLength(7);
      expect(w.days.map((d) => d.d), w.id).toEqual(DAY_ORDER);
      expect(w.days[0].date, `${w.id} starts on dateStart`).toBe(w.dateStart);
      expect(w.days[6].date, `${w.id} ends on dateEnd`).toBe(w.dateEnd);
      w.days.forEach((d, i) => {
        // weeksSchema checks the date FORMAT; the range check lives only in
        // generatedPlanSchema's superRefine, which hand-authored weeks skip.
        expect(d.date >= w.dateStart && d.date <= w.dateEnd, `${w.id} ${d.d} ${d.date} in range`).toBe(true);
        expect(d.date, `${w.id} ${d.d} contiguous`).toBe(addDays(w.dateStart, i));
      });
    }
  });

  it('runs 8:00 am Mon–Fri only — no running on Saturday or Sunday', () => {
    for (const w of MAINTENANCE_WEEKS) {
      for (const d of w.days.filter((x) => x.d === 'sat' || x.d === 'sun')) {
        expect(d.type, `${w.id} ${d.d}`).toBe('REST');
        expect(d.km, `${w.id} ${d.d} km`).toBeUndefined();
      }
    }
  });

  it('puts the long run on Monday in every week', () => {
    for (const w of MAINTENANCE_WEEKS) {
      const longs = w.days.filter((d) => d.type === 'LONG');
      expect(longs, w.id).toHaveLength(1);
      expect(longs[0].d, w.id).toBe('mon');
    }
  });

  it('carries the leg day on Thursday — gym template in weeks 1–3 and 6–8, travel circuit in 4–5', () => {
    for (const w of MAINTENANCE_WEEKS) {
      const thu = w.days.find((d) => d.d === 'thu')!;
      expect(thu.type, w.id).toBe('REST');
      if (GYM_WEEK_IDS.includes(w.id)) {
        expect(thu.workoutId, `${w.id} thu workoutId`).toBe('legs');
        expect(thu.gym, `${w.id} thu gym`).toBe('Legs');
      } else {
        expect(TRAVEL_WEEK_IDS, 'every week is gym or travel').toContain(w.id);
        expect(thu.workoutId, `${w.id} thu has no gym template`).toBeUndefined();
        expect(thu.notes ?? '', `${w.id} thu names the travel circuit`).toMatch(/travel circuit|bodyweight/i);
      }
    }
  });

  it('adds each week’s session km up to its targetKm', () => {
    for (const w of MAINTENANCE_WEEKS) {
      const km = w.days.reduce((sum, d) => sum + (d.km ?? 0), 0);
      expect(km, `${w.id} km sum`).toBe(w.targetKm);
    }
  });

  it('follows the brief’s volume progression', () => {
    expect(MAINTENANCE_WEEKS.map((w) => w.targetKm)).toEqual([24, 29, 32, 28, 22, 22, 35, 36]);
  });

  it('holds one quality session a week, and none in week 1', () => {
    const workouts = MAINTENANCE_WEEKS.map((w) => w.days.filter((d) => d.type === 'WORKOUT'));
    // Week 1 is easy running plus hill sprints — the first quality day is week 2.
    expect(workouts[0]).toHaveLength(0);
    for (const [i, w] of workouts.slice(1).entries()) {
      expect(w, MAINTENANCE_WEEKS[i + 1].id).toHaveLength(1);
    }
  });

  it('flags the two coast cutback weeks and nothing else', () => {
    expect(MAINTENANCE_WEEKS.filter((w) => w.cutback).map((w) => w.id)).toEqual(['m5', 'm6']);
    expect(MAINTENANCE_WEEKS.some((w) => w.peak)).toBe(false);
    expect(MAINTENANCE_WEEKS.some((w) => w.race)).toBe(false);
    expect(MAINTENANCE_WEEKS.some((w) => w.days.some((d) => d.type === 'RACE'))).toBe(false);
  });
});

describe('MAINTENANCE_PHASES', () => {
  it('covers every phase the weeks reference', () => {
    const nums = new Set(MAINTENANCE_PHASES.map((p) => p.num));
    for (const w of MAINTENANCE_WEEKS) {
      expect(nums.has(w.phase), `${w.id} phase ${w.phase}`).toBe(true);
    }
  });

  it('is three bands: Rebuild 1-3, Summer Travel 4-6, Build 7-8', () => {
    expect(MAINTENANCE_PHASES.map((p) => [p.num, p.name, p.weeks])).toEqual([
      [1, 'Rebuild', '1-3'],
      [2, 'Summer Travel', '4-6'],
      [3, 'Build', '7-8'],
    ]);
  });
});
