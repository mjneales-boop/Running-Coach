/**
 * Post-Lisbon maintenance block — Mon 7 Dec 2026 → Sun 31 Jan 2027.
 *
 * Hand-authored, not generated: 8 weeks of fitness-and-enjoyment training with
 * no target race. Spliced onto the owner's live plan row by
 * `scripts/start-maintenance-block.ts`.
 *
 * The block was originally written to start 30 Nov. Moving the start back a week
 * is NOT a seven-day shift of the whole thing: weeks 3–5 are pinned to real
 * dates — the coast trip runs 22 Dec – 6 Jan, Christmas is Christmas, and the
 * drive home is 6 Jan. So the Rebuild phase absorbs the week instead (2 weeks
 * rather than 3, dropping the pre-trip sub-T session), and the Build phase gains
 * one, which also smooths the jump out of the trip: 22 → 30 → 35 → 36 rather
 * than 22 → 35.
 *
 * Constraints baked in here, not enforced by the schema:
 *   - 4 runs/week, long run on Monday, nothing on Saturday or Sunday.
 *   - One quality session a week, done by feel. Week 1 has none.
 *   - Thursday is legs + mobility; weeks 3–4 swap the gym for a bodyweight
 *     circuit because of the trip, and week 5's gym day is the first one back.
 *
 * `src/constants/__tests__/maintenancePlan.test.ts` asserts all of the above,
 * plus that every week's session km add up to its `targetKm`. Paces come from
 * the athlete's existing zones (Easy 6:30–7:00, Steady 6:00–6:20, Sub-T
 * 5:25–5:35) and are NOT recalibrated here — see the HR-band caution in
 * `plan.ts` before touching zone numbers.
 */
import type { Week, PhaseInfo } from '../types';

export const MAINTENANCE_PHASES: PhaseInfo[] = [
  { num: 1, name: 'Rebuild',       short: 'REBUILD', weeks: '1-2', color: '#2C7CB0', blurb: 'Back to rhythm · easy volume + strides' },
  { num: 2, name: 'Summer Travel', short: 'TRAVEL',  weeks: '3-5', color: '#2497CE', blurb: 'Coast trip · run by feel, keep the habit' },
  { num: 3, name: 'Build',         short: 'BUILD',   weeks: '6-8', color: '#16B9DC', blurb: 'Sub-T reps + 5 km check-in' },
];

const LEGS_NOTE_BASE = 'Running-specific legs + mobility, ~50 min. Mobility first, pogos before lifting.';

export const MAINTENANCE_WEEKS: Week[] = [
  // ──────── PHASE 1 — REBUILD (2 weeks to the trip) ────────
  {
    id: 'm1', label: 'Week 1 · Back to it', num: '1', phase: 1,
    dateStart: '2026-12-07', dateEnd: '2026-12-13', targetKm: 24,
    days: [
      { d: 'mon', date: '2026-12-07', type: 'LONG',  title: 'Long 8 km easy', km: 8, pace: '6:30–7:00', notes: 'First proper run since the 4.8 km on 28 Oct — about six weeks. Legs may feel heavy, which is normal. Conversational the whole way; walk a hill if HR passes 155.' },
      { d: 'tue', date: '2026-12-08', type: 'EASY',  title: 'Easy 5 km', km: 5, pace: '6:30–7:00' },
      { d: 'wed', date: '2026-12-09', type: 'EASY',  title: 'Easy 6 km + 6×8s hill sprints', km: 6, pace: '6:30–7:00', notes: 'Sprints at the end: 8s hard uphill, walk back down, 2 min full recovery. Fast and relaxed, not a grind.' },
      { d: 'thu', date: '2026-12-10', type: 'REST',  title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: `${LEGS_NOTE_BASE} Week 1: 2 sets of the main lifts, RPE 6. Find your weights again; expect soreness.` },
      { d: 'fri', date: '2026-12-11', type: 'EASY',  title: 'Easy 5 km + strides', km: 5, pace: '6:30–7:00', strides: '4×20s' },
      { d: 'sat', date: '2026-12-12', type: 'REST',  title: 'Rest' },
      { d: 'sun', date: '2026-12-13', type: 'REST',  title: 'Rest' },
    ],
  },
  {
    id: 'm2', label: 'Week 2 · Last week at home', num: '2', phase: 1,
    dateStart: '2026-12-14', dateEnd: '2026-12-20', targetKm: 29,
    days: [
      { d: 'mon', date: '2026-12-14', type: 'LONG',    title: 'Long 10 km easy', km: 10, pace: '6:30–7:00' },
      { d: 'tue', date: '2026-12-15', type: 'EASY',    title: 'Easy 6 km', km: 6, pace: '6:30–7:00' },
      { d: 'wed', date: '2026-12-16', type: 'WORKOUT', title: 'Fartlek 8×1 min smooth', km: 7, notes: '2 km easy, then 8×(1 min smooth / 1 min easy jog), then easy home. "Smooth" is about 10 km effort: fast but relaxed shoulders. End feeling you could do 2 more. First quality session of the block — err on the easy side.' },
      { d: 'thu', date: '2026-12-17', type: 'REST',    title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: `${LEGS_NOTE_BASE} Full sets, RPE 7. Last gym session before the trip.` },
      { d: 'fri', date: '2026-12-18', type: 'EASY',    title: 'Easy 6 km + strides', km: 6, pace: '6:30–7:00', strides: '6×20s' },
      { d: 'sat', date: '2026-12-19', type: 'REST',    title: 'Rest' },
      { d: 'sun', date: '2026-12-20', type: 'REST',    title: 'Rest' },
    ],
  },
  // ──────── PHASE 2 — SUMMER TRAVEL (trip 22 Dec – 6 Jan) ────────
  {
    id: 'm3', label: 'Week 3 · Trip starts', num: '3', phase: 2,
    dateStart: '2026-12-21', dateEnd: '2026-12-27', targetKm: 28,
    days: [
      { d: 'mon', date: '2026-12-21', type: 'LONG',    title: 'Long 11 km easy', km: 11, pace: '6:30–7:00', notes: 'Last long run at home before the trip.' },
      { d: 'tue', date: '2026-12-22', type: 'EASY',    title: 'Easy 6 km · Castlemaine', km: 6, pace: '6:30–7:00', notes: 'Friend arrives. Take him on a local loop if he runs.' },
      { d: 'wed', date: '2026-12-23', type: 'WORKOUT', title: 'Fartlek by feel · Melbourne', km: 6, notes: 'Unstructured: surge to the next tree, bridge or bend whenever you feel like it, 6–10 times, 20–60s each, easy in between. Play, not a workout.' },
      { d: 'thu', date: '2026-12-24', type: 'REST',    title: 'Legs + mobility (travel circuit)', notes: 'No gym. Bodyweight, 3 rounds, ~25 min: Bulgarian split squat 10/side (back foot on bench/esky) · single-leg glute bridge 12/side · single-leg calf raise off a step 15/side (bent knee + straight knee) · pogo hops 20 · Copenhagen plank 20s/side · side plank 30s/side. Then 5 min hips + ankles.' },
      { d: 'fri', date: '2026-12-25', type: 'EASY',    title: 'Easy 5 km · Christmas (optional)', km: 5, pace: '6:30–7:00', notes: 'Optional. If the day gets away from you, skip it; it counts as honoured.' },
      { d: 'sat', date: '2026-12-26', type: 'REST',    title: 'Rest' },
      { d: 'sun', date: '2026-12-27', type: 'REST',    title: 'Rest' },
    ],
  },
  {
    id: 'm4', label: 'Week 4 · Coast', num: '4', phase: 2, cutback: true,
    dateStart: '2026-12-28', dateEnd: '2027-01-03', targetKm: 22,
    days: [
      { d: 'mon', date: '2026-12-28', type: 'LONG',    title: 'Long ~60 min easy · trail or beach', km: 10, duration: 60, pace: '6:30–7:00', notes: 'Time, not distance. Sand and trails are slower, so run by effort and ignore pace.' },
      { d: 'tue', date: '2026-12-29', type: 'REST',    title: 'Rest or surf' },
      { d: 'wed', date: '2026-12-30', type: 'WORKOUT', title: 'Beach fartlek 10×30s', km: 6, notes: 'Firm sand near the waterline. 10×(30s quick / 90s easy). Barefoot is fine for the surges only if the sand is smooth and firm.' },
      { d: 'thu', date: '2026-12-31', type: 'REST',    title: 'Legs + mobility (travel circuit)', notes: 'Same bodyweight circuit as last week: 3 rounds. If you surfed hard, do 2 rounds plus the mobility.' },
      { d: 'fri', date: '2027-01-01', type: 'EASY',    title: 'Easy 6 km', km: 6, pace: '6:30–7:00', notes: 'New Year. Easy only.' },
      { d: 'sat', date: '2027-01-02', type: 'REST',    title: 'Rest' },
      { d: 'sun', date: '2027-01-03', type: 'REST',    title: 'Rest' },
    ],
  },
  {
    id: 'm5', label: 'Week 5 · Home again', num: '5', phase: 2, cutback: true,
    dateStart: '2027-01-04', dateEnd: '2027-01-10', targetKm: 22,
    days: [
      { d: 'mon', date: '2027-01-04', type: 'LONG',    title: 'Long 9 km easy · last coast run', km: 9, pace: '6:30–7:00' },
      { d: 'tue', date: '2027-01-05', type: 'EASY',    title: 'Easy 6 km', km: 6, pace: '6:30–7:00' },
      { d: 'wed', date: '2027-01-06', type: 'REST',    title: 'Rest · travel home' },
      { d: 'thu', date: '2027-01-07', type: 'REST',    title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: `${LEGS_NOTE_BASE} First gym session in 3 weeks: drop loads ~10%, RPE 6–7.` },
      { d: 'fri', date: '2027-01-08', type: 'WORKOUT', title: 'Fartlek 6×2 min smooth', km: 7, notes: '2 km easy, 6×(2 min smooth / 1 min jog), easy home. Re-entry session: smooth, not hard.' },
      { d: 'sat', date: '2027-01-09', type: 'REST',    title: 'Rest' },
      { d: 'sun', date: '2027-01-10', type: 'REST',    title: 'Rest' },
    ],
  },
  // ──────── PHASE 3 — BUILD ────────
  {
    id: 'm6', label: 'Week 6 · Back to structure', num: '6', phase: 3,
    dateStart: '2027-01-11', dateEnd: '2027-01-17', targetKm: 30,
    days: [
      { d: 'mon', date: '2027-01-11', type: 'LONG',    title: 'Long 11 km easy', km: 11, pace: '6:30–7:00', notes: 'First full week back. January heat: carry water, start on time.' },
      { d: 'tue', date: '2027-01-12', type: 'EASY',    title: 'Easy 6 km', km: 6, pace: '6:30–7:00' },
      { d: 'wed', date: '2027-01-13', type: 'WORKOUT', title: 'Sub-T 5×3 min', km: 8, pace: '5:25–5:35', chartPace: { category: 'subThreshold', secPerKm: 330 }, notes: '2 km easy, 5×3 min at sub-T with 2 min easy jog, easy home. First sub-T of the block: comfortably hard, you could speak a short sentence. In heat, run the effort and let the pace go.' },
      { d: 'thu', date: '2027-01-14', type: 'REST',    title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: `${LEGS_NOTE_BASE} Back to full loads if last week felt fine, RPE 7.` },
      { d: 'fri', date: '2027-01-15', type: 'EASY',    title: 'Easy 5 km + strides', km: 5, pace: '6:30–7:00', strides: '6×20s' },
      { d: 'sat', date: '2027-01-16', type: 'REST',    title: 'Rest' },
      { d: 'sun', date: '2027-01-17', type: 'REST',    title: 'Rest' },
    ],
  },
  {
    id: 'm7', label: 'Week 7', num: '7', phase: 3,
    dateStart: '2027-01-18', dateEnd: '2027-01-24', targetKm: 35,
    days: [
      { d: 'mon', date: '2027-01-18', type: 'LONG',    title: 'Long 13 km · last 3 km steady', km: 13, pace: '6:30–7:00', notes: 'Easy 10 km, then steady (6:00–6:20) for 3. January heat: carry water, start on time.' },
      { d: 'tue', date: '2027-01-19', type: 'EASY',    title: 'Easy 7 km', km: 7, pace: '6:30–7:00' },
      { d: 'wed', date: '2027-01-20', type: 'WORKOUT', title: 'Sub-T 4×5 min', km: 9, pace: '5:25–5:35', chartPace: { category: 'subThreshold', secPerKm: 330 }, notes: '2 km easy, 4×5 min at sub-T with 90s jog, easy home. Same effort every rep: if rep 4 is the fastest, the first was too cautious; if it is the slowest, the first was too hot.' },
      { d: 'thu', date: '2027-01-21', type: 'REST',    title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: `${LEGS_NOTE_BASE} RPE 7–8. Add load where last week felt easy.` },
      { d: 'fri', date: '2027-01-22', type: 'EASY',    title: 'Easy 6 km + 8×8s hill sprints', km: 6, pace: '6:30–7:00', notes: '8s hard uphill, walk down, full recovery.' },
      { d: 'sat', date: '2027-01-23', type: 'REST',    title: 'Rest' },
      { d: 'sun', date: '2027-01-24', type: 'REST',    title: 'Rest' },
    ],
  },
  {
    id: 'm8', label: 'Week 8 · Check-in', num: '8', phase: 3,
    dateStart: '2027-01-25', dateEnd: '2027-01-31', targetKm: 36,
    days: [
      { d: 'mon', date: '2027-01-25', type: 'LONG',    title: 'Long 14 km easy', km: 14, pace: '6:30–7:00' },
      { d: 'tue', date: '2027-01-26', type: 'EASY',    title: 'Easy 7 km + strides', km: 7, pace: '6:30–7:00', strides: '4×20s', notes: 'Keep it short and light. Tomorrow is the check-in.' },
      { d: 'wed', date: '2027-01-27', type: 'WORKOUT', title: '5 km time trial', km: 9, notes: '2 km easy + 4 strides, 5 km honest effort, 2 km easy. First km controlled, then build. Flat route, early start if hot. The result is a data point for the week-8 review, not a verdict.' },
      { d: 'thu', date: '2027-01-28', type: 'REST',    title: 'Legs + mobility (gym)', gym: 'Legs', workoutId: 'legs', notes: `${LEGS_NOTE_BASE} Day after the time trial: RPE 6–7, skip pogos if your calves are cooked.` },
      { d: 'fri', date: '2027-01-29', type: 'EASY',    title: 'Easy 6 km', km: 6, pace: '6:30–7:00' },
      { d: 'sat', date: '2027-01-30', type: 'REST',    title: 'Rest · block review' },
      { d: 'sun', date: '2027-01-31', type: 'REST',    title: 'Rest' },
    ],
  },
];
