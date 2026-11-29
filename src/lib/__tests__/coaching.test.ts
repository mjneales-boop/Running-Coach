import { describe, it, expect } from 'vitest';
import { guideEntriesForDay } from '../coaching';
import { buildSessionGuide } from '../sessionGuides';
import { MAINTENANCE_WEEKS } from '../../constants/maintenancePlan';
import type { Day, DayAbbr } from '../../types';

const ZONES = [
  { name: 'Recovery', pace: '7:00–7:30', hr: '<140' },
  { name: 'Easy', pace: '6:30–7:00', hr: '140–155' },
  { name: 'Steady', pace: '6:00–6:20', hr: '155–165' },
  { name: 'Marathon (MP)', pace: '5:41', hr: '165–175' },
  { name: 'Sub-T', pace: '5:25–5:35', hr: '175–185' },
  { name: 'Threshold', pace: '5:10–5:20', hr: '185–190' },
  { name: 'VO2 / CV', pace: '4:55–5:05', hr: '190+' },
];

const guide = buildSessionGuide({ zones: ZONES });

const keysFor = (day: Partial<Day>): string[] =>
  guideEntriesForDay({ d: 'wed', date: '2026-12-09', type: 'WORKOUT', title: '', ...day } as Day, guide)
    .map((e) => e.key);

/** The real authored session, so the test breaks if a title is reworded. */
const planDay = (weekId: string, d: DayAbbr): Day => {
  const week = MAINTENANCE_WEEKS.find((w) => w.id === weekId);
  if (!week) throw new Error(`no week ${weekId}`);
  const day = week.days.find((x) => x.d === d);
  if (!day) throw new Error(`no ${d} in ${weekId}`);
  return day;
};

describe('guideEntriesForDay — WORKOUT classification', () => {
  it('matches a time trial by name', () => {
    expect(keysFor({ title: '5 km time trial' })).toEqual(['timeTrial']);
    expect(keysFor({ title: '5km timetrial' })).toEqual(['timeTrial']);
    expect(keysFor({ title: 'Check-in', notes: 'A 5 km Time Trial on a flat route.' })).toEqual(['timeTrial']);
  });

  it('matches a fartlek by name', () => {
    expect(keysFor({ title: 'Fartlek 8×1 min smooth' })).toEqual(['fartlek']);
    expect(keysFor({ title: 'Beach fartlek 10×30s' })).toEqual(['fartlek']);
    expect(keysFor({ title: 'Fartlek by feel · Melbourne' })).toEqual(['fartlek']);
  });

  // Regression: both of these used to fall through to the default and be given
  // the sub-T guide, which prescribes holding back below the redline — exactly
  // the wrong instruction for a time trial.
  it('still sends a sub-T session to the sub-T guide', () => {
    expect(keysFor({ title: 'Sub-T 5×3 min' })).toEqual(['subThreshold']);
    expect(keysFor({ title: 'Sub-T 4×5 min', pace: '5:25–5:35' })).toEqual(['subThreshold']);
    expect(keysFor({ title: 'Sub-threshold reps' })).toEqual(['subThreshold']);
  });

  it('leaves the threshold, MP and CV branches alone', () => {
    expect(keysFor({ title: '3×10 min @ threshold' })).toEqual(['threshold']);
    expect(keysFor({ title: '5×1km @ MP' })).toEqual(['marathonPace']);
    expect(keysFor({ title: '6×400m @ CV' })).toEqual(['vo2']);
    expect(keysFor({ title: 'Steady 8 km' })).toEqual(['steady']);
  });
});

describe('guideEntriesForDay — EASY runs with rep recovery in the notes', () => {
  const easy = (title: string, notes: string) => keysFor({ type: 'EASY', title, notes });

  // Regression: the authored hill-sprint and stride notes say "full recovery",
  // meaning the walk back between reps. That matched the recovery-RUN pattern,
  // so a hill-sprint morning was described as the easiest run on the schedule.
  it('treats inter-rep recovery as an easy run, not a recovery run', () => {
    expect(easy('Easy 6 km + 6×8s hill sprints', 'Sprints at the end: 8s hard uphill, walk back down, 2 min full recovery. Fast and relaxed, not a grind.')).toEqual(['easy', 'hillSprints']);
    expect(easy('Easy 6 km + 8×8s hill sprints', '8s hard uphill, walk down, full recovery.')).toEqual(['easy', 'hillSprints']);
    expect(easy('Easy 5 km + 4×100m strides', 'Early morning. Strides on flat, full recovery.')).toEqual(['easy']);
    expect(easy('Easy 8 km', '90s jog recovery between reps.')).toEqual(['easy']);
    expect(easy('Easy 8 km', 'Walk-back recovery.')).toEqual(['easy']);
  });

  it('still recognises a day the notes genuinely call a recovery day', () => {
    expect(easy('Easy 8 km', 'True recovery day the morning after the long run.')).toEqual(['recovery']);
    expect(easy('Recovery 5 km', '')).toEqual(['recovery']);
    expect(easy('Shakeout 4 km', '')).toEqual(['recovery']);
  });
});

describe('guideEntriesForDay — leg day is not a rest day', () => {
  it('emits no rest guide for a REST day carrying a workoutId', () => {
    expect(keysFor({ type: 'REST', title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs' })).toEqual([]);
  });

  it('still emits the rest guide for a genuine day off', () => {
    expect(keysFor({ type: 'REST', title: 'Rest' })).toEqual(['rest']);
    // The travel circuit has no gym template, so it keeps the rest-day framing.
    expect(keysFor({ type: 'REST', title: 'Legs + mobility (travel circuit)' })).toEqual(['rest']);
  });
});

describe('guideEntriesForDay — the authored maintenance block', () => {
  const cases: [string, DayAbbr, string[]][] = [
    ['m1', 'mon', ['long']],
    ['m1', 'wed', ['easy', 'hillSprints']],
    ['m1', 'thu', []],
    ['m1', 'fri', ['easy', 'strides']],
    ['m1', 'sat', ['rest']],
    ['m2', 'wed', ['fartlek']],
    ['m2', 'thu', []],
    ['m2', 'fri', ['easy', 'strides']],
    ['m3', 'mon', ['long']],
    ['m3', 'wed', ['fartlek']],
    ['m3', 'thu', ['rest']],
    ['m4', 'mon', ['long']],
    ['m4', 'tue', ['rest']],
    ['m4', 'wed', ['fartlek']],
    ['m4', 'thu', ['rest']],
    ['m5', 'wed', ['rest']],
    ['m5', 'thu', []],
    ['m5', 'fri', ['fartlek']],
    ['m6', 'wed', ['subThreshold']],
    ['m6', 'thu', []],
    ['m6', 'fri', ['easy', 'strides']],
    ['m7', 'wed', ['subThreshold']],
    ['m7', 'fri', ['easy', 'hillSprints']],
    ['m8', 'tue', ['easy', 'strides']],
    ['m8', 'wed', ['timeTrial']],
    ['m8', 'thu', []],
  ];

  it.each(cases)('%s %s → %j', (weekId, d, expected) => {
    expect(guideEntriesForDay(planDay(weekId, d), guide).map((e) => e.key)).toEqual(expected);
  });

  it('never leaves a running day without a guide', () => {
    for (const w of MAINTENANCE_WEEKS) {
      for (const d of w.days.filter((x) => x.type !== 'REST')) {
        expect(guideEntriesForDay(d, guide).length, `${w.id} ${d.d}`).toBeGreaterThan(0);
      }
    }
  });
});
