/**
 * One-off: start the post-Lisbon maintenance block on the owner's live plan.
 *
 *   npx tsx scripts/start-maintenance-block.ts          # dry run: verify + report, writes nothing
 *   npx tsx scripts/start-maintenance-block.ts --apply  # writes, then re-verifies from the DB
 *
 * Required env (.env at the repo root):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_EMAIL
 *
 * Unlike scripts/restructure-plan.ts this does not splice: the marathon block is
 * finished, so the whole `weeks` array is replaced by the 8-week maintenance
 * block and the old one is kept as an inactive archive row.
 *
 * Why an in-place UPDATE and not a new row + `active` flip: `plans_one_active_per_user`
 * is a partial unique index on (user_id) WHERE active, so two active rows are
 * impossible even momentarily. The unavoidable two-statement flip would leave a
 * window with zero active plans, during which the app renders the onboarding
 * wizard — and if the second statement failed, it would stay there. A single
 * UPDATE of the JSONB is atomic and never touches `active`.
 *
 * What it deliberately leaves alone:
 *   - zones. The block is written against the existing ones; recalibrating from
 *     the week-8 time trial is a separate decision (see the HR-band caution in
 *     src/constants/plan.ts).
 *   - profiles.race_time. That is the race START time ('08:00'), not a result.
 *   - every completion, strength log, readiness entry and Strava activity. New
 *     week ids are m1–m8, the marathon's were pre1–w16, so nothing collides.
 *   - swaps keyed to marathon weeks. They are history, not stale pointers: the
 *     weeks they name leave the plan entirely, so they can never render again.
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { MAINTENANCE_WEEKS, MAINTENANCE_PHASES } from '../src/constants/maintenancePlan';
import { weeksSchema } from '../lib/planSchema';
import type { Week, Zone } from '../src/types';

const BLOCK_START = '2026-12-07';
const BLOCK_END = '2027-01-31';
const EXPECTED_WEEK_IDS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'];
const EXPECTED_TARGETS = [24, 29, 28, 22, 22, 30, 35, 36];
const GYM_WEEK_IDS = ['m1', 'm2', 'm5', 'm6', 'm7', 'm8'];
const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** D2 — the Lisbon result, kept so the generator has it at the week-8 review. */
const LISBON_RESULT = { distance: 'Marathon', time: '4:17:27' };

/**
 * D1 — this block ends in a review with Max, not in a generated continuation.
 * Needs migration 0005. `--skip-d1` applies everything else and leaves the flag
 * for later; auto-extension would not fire until AUTO_EXTEND_FIRES anyway.
 */
const SET_AUTO_EXTEND_FALSE = !process.argv.includes('--skip-d1');
const AUTO_EXTEND_FIRES = '2027-01-25'; // m8.dateStart — when useBlockExtension would fire

/** Race fields cleared so `isRace` is false. `race_time` is NOT one of them. */
const RACE_FIELDS = ['race_name', 'race_date', 'race_location', 'goal_time', 'goal_pace'] as const;

const APPLY = process.argv.includes('--apply');

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing env var ${name}`);
    process.exit(1);
  }
  return v;
}

const admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const OWNER_EMAIL = requireEnv('OWNER_EMAIL');

let failures = 0;
const ok = (msg: string, detail = '') => console.log(`  ✓ ${msg.padEnd(54)}${detail}`);
const bad = (msg: string, detail = '') => {
  failures++;
  console.log(`  ✗ ${msg.padEnd(54)}${detail}`);
};
const check = (cond: boolean, msg: string, detail = '') => (cond ? ok(msg, detail) : bad(msg, detail));

async function fail(step: string, error: unknown): Promise<never> {
  console.error(`✗ ${step}:`, error);
  process.exit(1);
}

/** Key-order-insensitive deep equality — Postgres JSONB does not preserve it. */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v as object).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}
const eq = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Every acceptance criterion from the brief, run against whatever it is handed. */
function verify(weeks: Week[], zones: Zone[], liveZones: Zone[], mode: string) {
  console.log('\nAcceptance criteria');

  check(mode === 'general', "mode is 'general'", mode);
  check(eq(weeks.map((w) => w.id), EXPECTED_WEEK_IDS), 'week ids are m1–m8', weeks.map((w) => w.id).join(','));
  check(weeks.length === 8, 'exactly 8 weeks', `${weeks.length}`);
  check(
    weeks[0]?.dateStart === BLOCK_START && weeks[weeks.length - 1]?.dateEnd === BLOCK_END,
    'block spans 7 Dec 2026 → 31 Jan 2027',
    `${weeks[0]?.dateStart} → ${weeks[weeks.length - 1]?.dateEnd}`,
  );
  check(eq(weeks.map((w) => w.targetKm), EXPECTED_TARGETS), 'weekly targets match the brief', weeks.map((w) => w.targetKm).join('/'));

  const shapeBad = weeks.filter(
    (w) => w.days.length !== 7 || !eq(w.days.map((d) => d.d), DAY_ORDER) || w.days.some((d, i) => d.date !== addDays(w.dateStart, i)),
  );
  check(shapeBad.length === 0, '7 days per week, mon→sun, contiguous dates', shapeBad.map((w) => w.id).join(',') || '');

  const outOfRange = weeks.flatMap((w) => w.days.filter((d) => d.date < w.dateStart || d.date > w.dateEnd).map((d) => `${w.id} ${d.d}`));
  check(outOfRange.length === 0, 'every day sits inside its week range', outOfRange.join(',') || '');

  const weekendRunning = weeks.flatMap((w) =>
    w.days.filter((d) => (d.d === 'sat' || d.d === 'sun') && (d.type !== 'REST' || d.km != null)).map((d) => `${w.id} ${d.d}`),
  );
  check(weekendRunning.length === 0, 'no running on Saturday or Sunday', weekendRunning.join(',') || '');

  const mondayLongs = weeks.filter((w) => w.days.filter((d) => d.type === 'LONG').length === 1 && w.days.find((d) => d.type === 'LONG')?.d === 'mon');
  check(mondayLongs.length === weeks.length, 'one long run a week, on Monday', `${mondayLongs.length}/${weeks.length}`);

  const gymBad = weeks.filter((w) => {
    const thu = w.days.find((d) => d.d === 'thu');
    const wantsGym = GYM_WEEK_IDS.includes(w.id);
    return wantsGym ? thu?.workoutId !== 'legs' || thu?.gym !== 'Legs' : !!thu?.workoutId || !/circuit|bodyweight/i.test(thu?.notes ?? '');
  });
  check(gymBad.length === 0, 'Thursday is the gym leg day (travel circuit in 4–5)', gymBad.map((w) => w.id).join(',') || '');

  const kmBad = weeks.filter((w) => w.days.reduce((s, d) => s + (d.km ?? 0), 0) !== w.targetKm);
  check(kmBad.length === 0, 'session km add up to targetKm in every week', kmBad.map((w) => w.id).join(',') || '');

  const games = weeks.flatMap((w) => w.days.filter((d) => d.type === 'GAME'));
  check(games.length === 0, 'no GAME days (soccer season is over)', `${games.length}`);
  const races = weeks.flatMap((w) => w.days.filter((d) => d.type === 'RACE'));
  check(races.length === 0 && !weeks.some((w) => w.race), 'no race day and no race week', `${races.length}`);

  const phaseNums = new Set(MAINTENANCE_PHASES.map((p) => p.num));
  const orphanPhase = weeks.filter((w) => !phaseNums.has(w.phase));
  check(orphanPhase.length === 0, 'every week maps to a declared phase', orphanPhase.map((w) => w.id).join(',') || '');

  const parsed = weeksSchema.safeParse(weeks);
  check(parsed.success, 'passes the zod week schema', parsed.success ? '' : JSON.stringify(parsed.error.issues[0]));

  check(eq(zones, liveZones), 'zones untouched (pace, HR bands and order)');

  console.log('\nWeekly shape');
  const HARD = new Set(['LONG', 'WORKOUT']);
  for (const w of weeks) {
    const km = w.days.reduce((s, d) => s + (d.km ?? 0), 0);
    const hard = w.days.filter((d) => HARD.has(d.type)).length;
    const lifts = w.days.filter((d) => d.gym).length;
    const pattern = w.days.map((d) => d.type.slice(0, 4)).join(' ');
    console.log(
      `  ${w.id.padEnd(3)} ${String(km).padStart(3)} km / ${String(w.targetKm).padEnd(3)} target  ` +
        `hard ${hard}  lifts ${lifts}  ${w.cutback ? 'cutback' : '       '}  ${pattern}`,
    );
  }
}

async function main() {
  console.log(`Stride — start maintenance block · ${APPLY ? 'APPLY' : 'DRY RUN'}\n`);

  // 1. Owner
  const { data: list, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listErr) await fail('listUsers', listErr);
  const owner = list.users.find((u) => u.email?.toLowerCase() === OWNER_EMAIL.toLowerCase());
  if (!owner) await fail('owner lookup', `no user with email ${OWNER_EMAIL}`);
  const userId = owner!.id;
  console.log(`owner:     ${OWNER_EMAIL} (${userId})`);

  // 2. Live plan
  const { data: live, error: planErr } = await admin
    .from('plans')
    .select('id, mode, weeks, zones, phases, generated_at, active')
    .eq('user_id', userId)
    .eq('active', true)
    .maybeSingle();
  if (planErr) await fail('plan lookup', planErr);
  if (!live) await fail('plan lookup', 'no active plan — run `npm run seed:owner` first');
  const liveWeeks = live!.weeks as Week[];
  const liveZones = live!.zones as Zone[];
  console.log(`plan row:  ${live!.id}`);
  console.log(`           ${live!.mode} · ${liveWeeks.length} weeks · ${liveWeeks[0]?.dateStart} → ${liveWeeks[liveWeeks.length - 1]?.dateEnd}`);
  console.log(`           ${liveWeeks.map((w) => w.id).join(',')}`);

  // D1 needs migration 0005. Report it here; refuse to --apply without it.
  const { error: flagErr } = await admin.from('plans').select('auto_extend').eq('id', live!.id).maybeSingle();
  const hasAutoExtend = !flagErr;
  if (flagErr && flagErr.code !== '42703') await fail('auto_extend probe', flagErr);
  console.log(`auto_extend column: ${hasAutoExtend ? 'present' : 'MISSING — apply supabase/migrations/0005_plan_auto_extend.sql'}`);

  // 3. Verify what is about to be written
  verify(MAINTENANCE_WEEKS, liveZones, liveZones, 'general');

  // 4. Archive row (D3)
  // Labelled by what is actually being replaced: on the first run that is the
  // marathon plan, on a re-run (e.g. re-dating the block) it is the previous
  // maintenance block. Either way the outgoing weeks are kept before the UPDATE.
  console.log(`\nArchive of the outgoing plan — ${live!.mode}, ${liveWeeks.length} weeks (D3)`);
  const { data: archives, error: archErr } = await admin
    .from('plans')
    .select('id, weeks')
    .eq('user_id', userId)
    .eq('active', false);
  if (archErr) await fail('archive lookup', archErr);
  const existing = (archives ?? []).find((a) => eq(a.weeks, liveWeeks));
  if (existing) {
    console.log(`  ✓ an identical archive row already exists: ${existing.id}`);
  } else {
    console.log(`  → would insert: user_id=${userId} mode=${live!.mode} active=false`);
    console.log(`                  ${liveWeeks.length} weeks (${liveWeeks[0]?.dateStart} → ${liveWeeks[liveWeeks.length - 1]?.dateEnd}), zones + phases copied`);
    // generated_at is copied, not defaulted: api/generate-plan.ts rate-limits on
    // count(plans where generated_at >= today), so a fresh timestamp here would
    // silently burn one of the owner's three daily generations.
    console.log(`                  generated_at copied as ${live!.generated_at}`);
  }
  console.log(`  ${(archives ?? []).length} inactive row(s) already on file`);

  // 5. Profile (D2 + clearing the race)
  console.log('\nProfile changes');
  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('race_name, race_date, race_time, race_location, goal_time, goal_pace, recent_race_times')
    .eq('id', userId)
    .maybeSingle();
  if (profErr) await fail('profile lookup', profErr);
  if (!profile) await fail('profile lookup', 'no profile row');

  const profilePatch: Record<string, unknown> = {};
  for (const f of RACE_FIELDS) {
    const before = (profile as Record<string, unknown>)[f];
    if (before !== null) {
      profilePatch[f] = null;
      console.log(`  ${f.padEnd(16)} ${JSON.stringify(before)} → null`);
    } else {
      console.log(`  ${f.padEnd(16)} already null`);
    }
  }
  console.log(`  ${'race_time'.padEnd(16)} ${JSON.stringify(profile!.race_time)} — left alone (race START time, not a result)`);

  const times = (profile!.recent_race_times ?? []) as { distance: string; time: string }[];
  const already = times.some((t) => t.distance === LISBON_RESULT.distance && t.time === LISBON_RESULT.time);
  if (already) {
    console.log(`  ${'recent_race_times'.padEnd(16)} already contains ${LISBON_RESULT.time}`);
  } else {
    profilePatch.recent_race_times = [...times, LISBON_RESULT];
    console.log(`  recent_race_times ${JSON.stringify(times)} → ${JSON.stringify(profilePatch.recent_race_times)}  (D2)`);
  }

  // 6. Stale pointers. Completions and strength logs are never swept: m* keys
  //    cannot collide with pre*/w*, and strength logs are keyed by date only.
  console.log(`\nStale pointer sweep (anything the new layout could scramble)`);
  const newWeekIds = new Set(MAINTENANCE_WEEKS.map((w) => w.id));
  const blobPlan: { resource: string; value: Record<string, unknown> }[] = [];

  for (const resource of ['swaps', 'gymOverrides', 'exercise-overrides']) {
    const { data } = await admin.from('user_blobs').select('value').eq('user_id', userId).eq('resource', resource).maybeSingle();
    const value = (data?.value ?? null) as Record<string, unknown> | null;
    if (!value) {
      console.log(`  ${resource.padEnd(19)} absent`);
      continue;
    }
    const keys = Object.keys(value);
    // swaps are keyed by WEEK ID, the other two by DATE — a date filter would
    // silently match every week id, since 'w1' > '2026-11-30' as a string.
    const stale =
      resource === 'swaps'
        ? keys.filter((k) => newWeekIds.has(k))
        : keys.filter((k) => k >= BLOCK_START);
    const kept = keys.filter((k) => !stale.includes(k));
    console.log(`  ${resource.padEnd(19)} ${keys.length} key(s), ${stale.length} stale${stale.length ? `: ${stale.join(', ')}` : ''}`);
    if (resource === 'swaps' && kept.length) {
      console.log(`  ${''.padEnd(19)} ${kept.length} marathon-week key(s) kept as history: ${kept.join(', ')}`);
    }
    if (stale.length) {
      blobPlan.push({ resource, value: Object.fromEntries(Object.entries(value).filter(([k]) => !stale.includes(k))) });
    }
  }

  const { data: comps } = await admin.from('completions').select('key').eq('user_id', userId);
  const compKeys = (comps ?? []).map((r) => r.key as string);
  const colliding = compKeys.filter((k) => newWeekIds.has(k.replace(/-(mon|tue|wed|thu|fri|sat|sun)$/, '')));
  console.log(`  ${'completions'.padEnd(19)} ${compKeys.length} row(s), ${colliding.length} on a new week id${colliding.length ? `: ${colliding.join(', ')}` : ' — marathon history is untouched'}`);
  if (colliding.length) bad('completions do not collide with m1–m8', colliding.join(','));

  if (failures > 0) {
    console.log(`\n${failures} check(s) failed — nothing written. Fix src/constants/maintenancePlan.ts and re-run.`);
    process.exit(1);
  }
  if (!APPLY) {
    console.log('\nAll checks passed. Dry run — nothing written.');
    console.log('Would write:');
    console.log(`  plans ${live!.id}: mode → general, weeks → 8 maintenance weeks, phases → 3 bands${SET_AUTO_EXTEND_FALSE ? ', auto_extend → false' : ''}`);
    if (!existing) console.log('  plans: + 1 inactive archive row');
    console.log(`  profiles ${userId}: ${Object.keys(profilePatch).join(', ') || '(no change)'}`);
    console.log(`  user_blobs: ${blobPlan.map((b) => b.resource).join(', ') || '(no change)'}`);
    if (SET_AUTO_EXTEND_FALSE && !hasAutoExtend) {
      console.log('\n⚠ auto_extend is missing. Either apply migration 0005 first, or re-run with');
      console.log(`  --skip-d1 to write everything else — auto-extension would not fire until ${AUTO_EXTEND_FIRES}.`);
    }
    if (!SET_AUTO_EXTEND_FALSE) {
      console.log(`\n⚠ --skip-d1: auto-extension stays ON. Set it before ${AUTO_EXTEND_FIRES} or the block`);
      console.log('  will roll itself forward instead of ending at the week-8 review.');
    }
    console.log('\nRe-run with --apply to write.');
    return;
  }

  if (SET_AUTO_EXTEND_FALSE && !hasAutoExtend) {
    await fail(
      'auto_extend',
      'migration 0005_plan_auto_extend.sql has not been applied — run it in the Supabase SQL editor, or pass --skip-d1',
    );
  }

  // 7. Write
  console.log('\nApplying…');
  let archiveId = existing?.id as string | undefined;
  if (!archiveId) {
    const { data: ins, error } = await admin
      .from('plans')
      .insert({
        user_id: userId, mode: live!.mode, weeks: liveWeeks, zones: liveZones,
        phases: live!.phases, active: false, generated_at: live!.generated_at,
      })
      .select('id')
      .single();
    if (error) await fail('archive insert', error);
    archiveId = ins!.id as string;
    console.log(`  ✓ archive row: ${archiveId}`);
  } else {
    console.log(`  ✓ archive already on file: ${archiveId}`);
  }

  const planPatch: Record<string, unknown> = {
    mode: 'general',
    weeks: MAINTENANCE_WEEKS,
    phases: MAINTENANCE_PHASES,
  };
  if (SET_AUTO_EXTEND_FALSE) planPatch.auto_extend = false;
  const { error: updErr } = await admin.from('plans').update(planPatch).eq('id', live!.id);
  if (updErr) await fail('plan update', updErr);
  console.log(`  ✓ plan updated in place (8 weeks, zones and active untouched)`);

  if (Object.keys(profilePatch).length) {
    const { error } = await admin.from('profiles').update(profilePatch).eq('id', userId);
    if (error) await fail('profile update', error);
    console.log(`  ✓ profile: ${Object.keys(profilePatch).join(', ')}`);
  }

  const now = Date.now();
  for (const { resource, value } of blobPlan) {
    const { error } = await admin
      .from('user_blobs')
      .upsert({ user_id: userId, resource, value, updated_at: now }, { onConflict: 'user_id,resource' });
    if (error) await fail(`blob ${resource}`, error);
    console.log(`  ✓ ${resource}: stale keys removed`);
  }

  // 8. Re-verify from what is actually stored
  console.log('\nRe-reading from the database…');
  const { data: after, error: afterErr } = await admin
    .from('plans')
    .select('mode, weeks, zones, phases, active, auto_extend')
    .eq('id', live!.id)
    .single();
  if (afterErr) await fail('re-read', afterErr);
  failures = 0;
  verify(after!.weeks as Week[], after!.zones as Zone[], liveZones, after!.mode as string);
  check(after!.active === true, 'row is still the active plan', String(after!.active));
  check(eq(after!.phases, MAINTENANCE_PHASES), 'phases stored as 3 bands');
  if (SET_AUTO_EXTEND_FALSE) check(after!.auto_extend === false, 'auto_extend is false (D1)', String(after!.auto_extend));

  const { data: profAfter } = await admin
    .from('profiles')
    .select('race_name, race_date, race_time, race_location, goal_time, goal_pace, recent_race_times')
    .eq('id', userId)
    .single();
  const cleared = RACE_FIELDS.every((f) => (profAfter as Record<string, unknown>)[f] === null);
  check(cleared, 'race fields cleared → isRace is false');
  check(profAfter!.race_time !== null, 'race_time left alone', String(profAfter!.race_time));
  const timesAfter = (profAfter!.recent_race_times ?? []) as { distance: string; time: string }[];
  check(
    timesAfter.some((t) => t.time === LISBON_RESULT.time),
    'Lisbon result recorded (D2)',
    JSON.stringify(timesAfter),
  );

  console.log(
    failures === 0
      ? '\nDone. Hard-reload the PWA on the phone — the plan is fetched once on mount and blobs sync once per session.'
      : `\n⚠ ${failures} check(s) failed AFTER writing. Roll back with the SQL below.`,
  );
  console.log('\nRollback (paste into the Supabase SQL editor):');
  console.log(`  update plans p set mode = b.mode, weeks = b.weeks, zones = b.zones, phases = b.phases`);
  console.log(`  from plans b where p.id = '${live!.id}' and b.id = '${archiveId}';`);
  console.log(`  -- then restore the profile race fields by hand if needed.`);
  if (failures > 0) process.exit(1);
}

void main();
