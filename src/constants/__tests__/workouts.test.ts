import { describe, it, expect } from 'vitest';
import { WORKOUTS, MUSCLE_GROUPS } from '../workouts';

const legs = WORKOUTS.legs;
const allLegExercises = [...legs.blocks.flatMap((b) => b.exercises), ...legs.alternatives];

/**
 * Logged sets and progression charts are keyed by exercise id, so an id that
 * disappears takes its history off the Strength tab with it. This list is the
 * leg day as it stood through the Lisbon block — it may grow, never shrink.
 */
const PRE_MAINTENANCE_LEG_IDS = [
  'adductor-machine', 'abductor-machine',
  'runners-lunge', 'ankle-rockers',
  'squat', 'sl-rdl', 'bulgarian', 'hip-thrust',
  'calf-raise', 'march-bridge',
  'cable-crunch', 'leg-stretch',
  'goblet-squat', 'leg-press', 'barbell-squat', 'db-rdl',
];

describe('Leg Day template', () => {
  it('keeps every exercise id that already has logged history', () => {
    const ids = allLegExercises.map((e) => e.id);
    for (const id of PRE_MAINTENANCE_LEG_IDS) {
      expect(ids, `${id} must survive`).toContain(id);
    }
  });

  it('adds the maintenance-block additions', () => {
    const ids = legs.blocks.flatMap((b) => b.exercises).map((e) => e.id);
    expect(ids).toContain('hip-airplane');
    expect(ids).toContain('pogo-hops');
    expect(ids).toContain('soleus-raise');
    expect(ids).toContain('tib-raise');
    expect(ids).toContain('copenhagen');
  });

  it('puts the elastic work before the lifting', () => {
    const names = legs.blocks.map((b) => b.name);
    expect(names).toContain('Elastic');
    expect(names.indexOf('Elastic')).toBeLessThan(names.indexOf('Strength'));
    expect(names.indexOf('Mobility Prep')).toBeLessThan(names.indexOf('Elastic'));
  });

  it('is a running-support block, not a max-strength one', () => {
    const squat = legs.blocks.flatMap((b) => b.exercises).find((e) => e.id === 'squat');
    expect(squat?.sets).toBe(3);
  });

  it('has no duplicate exercise ids', () => {
    const ids = allLegExercises.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('every workout template', () => {
  // The Strength tab buckets tonnage by muscles[0]; an untagged exercise falls
  // into DEFAULT_MUSCLES ('core') and silently misattributes leg work.
  it('tags every exercise with a known muscle group', () => {
    for (const [id, workout] of Object.entries(WORKOUTS)) {
      const exercises = [...workout.blocks.flatMap((b) => b.exercises), ...workout.alternatives];
      for (const e of exercises) {
        expect(e.muscles, `${id}/${e.id} muscles`).toBeDefined();
        expect(e.muscles!.length, `${id}/${e.id} muscles`).toBeGreaterThan(0);
        for (const m of e.muscles!) {
          expect(MUSCLE_GROUPS, `${id}/${e.id} muscle ${m}`).toContain(m);
        }
      }
    }
  });
});
