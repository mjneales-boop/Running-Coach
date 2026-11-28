import type { Day, SessionType } from '../types';

export function restDayNote(): string {
  return "Nothing on the plan today — that's the work. This week only banks if you let it absorb. Legs up, eat well, sleep early.";
}

/**
 * A REST day that still prescribes work, or null for a genuine day off.
 *
 * `type: 'REST'` means "no running", not "nothing". The leg day is a REST day
 * carrying a `workoutId`, and on the coast trip it is a REST day whose work
 * lives in the title and notes. Rendering rest copy over either of those tells
 * the athlete to put their legs up on the day they are under a bar.
 */
export function restDayWork(day: Day | undefined): { tag: string; headline: string } | null {
  if (!day || day.type !== 'REST') return null;
  if (day.gym || day.workoutId) return { tag: 'Gym', headline: day.gym ?? 'Lift' };
  // Travel weeks drop the gym and keep the circuit, so the title is the signal.
  if (/\b(legs|mobility|circuit|strength|lift)\b/i.test(day.title)) {
    return { tag: 'Circuit', headline: 'Legs' };
  }
  return null;
}

/** Coach line for a leg day. The authored notes win — they are written for it. */
export function liftDayNote(day: Day): string {
  const authored = day.notes?.trim();
  if (authored) return authored;
  return 'No running today — this is the leg day. Mobility first, pogos before you lift, and leave a rep in the tank on every set.';
}

export function runDayNote(day: Day): string {
  switch (day.type) {
    case 'LONG':
      return 'Keep it honest and easy for the bulk of this one. If you feel strong late, let the pace drift down slightly — this is aerobic volume, not a workout.';
    case 'WORKOUT':
      return "Warm up fully before the fast stuff. Hit the paces, not the watch — if it's not clicking today, ease off and bank the aerobic work instead.";
    case 'EASY':
      return 'Conversational the whole way. This is recovery-adjacent — resist the urge to push it.';
    case 'BIKE':
      return 'Easy spin, heart rate low. Cross-training day — legs stay fresh for tomorrow.';
    case 'RACE':
      return "Today's the day. Trust the training, hold the plan, and enjoy every kilometre.";
    case 'GAME':
      return 'Treat this as a hard session, because it is. Warm up properly, fuel it like a workout, and get straight into recovery afterwards — tomorrow is a rest day for a reason.';
    default:
      return 'Stick to the plan and listen to how the body responds.';
  }
}

export const SESSION_TYPE_LABEL: Record<SessionType, string> = {
  LONG: 'Long run',
  WORKOUT: 'Workout',
  EASY: 'Easy run',
  BIKE: 'Bike',
  REST: 'Rest',
  RACE: 'Race day',
  GAME: 'Match day',
};

export const ACTION_LABEL: Record<SessionType, string> = {
  LONG: 'Mark run done',
  WORKOUT: 'Mark run done',
  EASY: 'Mark run done',
  RACE: 'Mark run done',
  BIKE: 'Mark bike done',
  REST: 'Complete',
  GAME: 'Mark game done',
};
