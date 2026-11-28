import type { GuideEntry } from './sessionGuides';
import type { Day, Week } from '../types';

/** Recovery BETWEEN reps — "full recovery", "walk-back recovery", "2 min jog recovery". */
const REP_RECOVERY =
  /\b(?:full|complete|standing|walk(?:ing)?[-\s]?back|walk|jog(?:ging)?|easy|\d+\s*(?:min|sec|s)\b[^.,;]{0,12}?)\s+recovery\b/gi;

export function guideEntriesForDay(day: Day, guide: Record<string, GuideEntry>): GuideEntry[] {
  const entries: GuideEntry[] = [];

  switch (day.type) {
    case 'LONG': {
      const text = day.title + ' ' + (day.notes ?? '');
      if (/fasted/i.test(text)) entries.push(guide.fasted);
      else if (/5:41|MP/.test(day.pace ?? '') || /MP/.test(day.title)) entries.push(guide.longMP);
      else entries.push(guide.long);
      break;
    }
    case 'EASY': {
      // "Recovery" in the notes usually means the walk-back between strides or
      // hill sprints, not a recovery RUN. Matching it raw told the athlete a
      // hill-sprint morning was "pure active recovery — the easiest run on the
      // schedule". Strip the inter-rep phrasings first, then classify; a note
      // that actually calls the day a recovery day still matches.
      const text = (day.title + ' ' + (day.notes ?? '')).replace(REP_RECOVERY, ' ');
      entries.push(/\brecovery\b|\bshakeout\b/i.test(text) ? guide.recovery : guide.easy);
      break;
    }
    case 'GAME':
      entries.push(guide.game);
      break;
    case 'BIKE':
      entries.push(guide.bike);
      break;
    case 'REST':
      // A REST day carrying a `workoutId` is a gym day, not a day off: the
      // running plan rests while the legs lift. Showing the rest guide there
      // tells the athlete to put their legs up on the one day they are under
      // a bar. The strength session has its own screen, so emit no guide.
      if (!day.workoutId) entries.push(guide.rest);
      break;
    case 'RACE':
      entries.push(guide.race);
      break;
    case 'WORKOUT': {
      const text = day.title + ' ' + (day.notes ?? '');
      // Classify by the session's NAME, never by pace digits. Pace numbers move
      // whenever the zones are recalibrated (they did — Aug 2026, when sub-T went
      // 5:00–5:15 → 5:25–5:35 and threshold 4:50–5:00 → 5:10–5:20) and digit-based
      // matching then silently reassigns guides. Sub-T is tested before threshold
      // because "sub-threshold" also matches the broader threshold patterns.
      // The bare-T patterns are deliberately case-SENSITIVE: /\bT\b/i matched any
      // stray lowercase "t" in the notes.
      if (/\bsteady\b/i.test(text)) entries.push(guide.steady);
      // Time trial and fartlek come before the sub-T / threshold checks and
      // before the fall-through default, which would otherwise hand both of
      // them the sub-T guide — wrong advice in opposite directions: a fartlek
      // is capped below sub-T, a time trial runs straight through it.
      else if (/time\s?trial/i.test(text)) entries.push(guide.timeTrial);
      else if (/\bfartlek\b/i.test(text)) entries.push(guide.fartlek);
      else if (/\bsub-?\s?t(hreshold)?\b/i.test(text)) entries.push(guide.subThreshold);
      else if (/\bthreshold\b/i.test(text) || /@\s*T\b|\bT\s*\(/.test(text)) entries.push(guide.threshold);
      // MP before CV: sessions like "5×1km @ MP + 5×200m @ CV" are MP work with a
      // short sharpener on the end, not CV sessions. A true CV session names no MP.
      else if (/\bMP\b|marathon pace/i.test(text)) entries.push(guide.marathonPace);
      else if (/\bCV\b|\bvo2\b/i.test(text)) entries.push(guide.vo2);
      else entries.push(guide.subThreshold);
      break;
    }
  }

  if (day.strides) entries.push(guide.strides);
  if (/hill sprint/i.test(day.title + ' ' + (day.notes ?? ''))) entries.push(guide.hillSprints);

  return entries.filter(Boolean);
}

export interface WorkoutPacePoint {
  weekId: string;
  weekNum: string;
  label: string;
  category: NonNullable<Day['chartPace']>['category'];
  secPerKm: number;
}

export function getWorkoutPaceProgression(weeks: Week[]): WorkoutPacePoint[] {
  return weeks
    .map((week) => ({ week, day: week.days.find((d) => d.chartPace) }))
    .filter((x): x is { week: Week; day: Day & { chartPace: NonNullable<Day['chartPace']> } } => !!x.day)
    .map(({ week, day }) => ({
      weekId: week.id,
      weekNum: week.num,
      label: `W${week.num}`,
      category: day.chartPace.category,
      secPerKm: day.chartPace.secPerKm,
    }));
}
