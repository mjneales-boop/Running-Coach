import { useEffect, useRef } from 'react';

interface SyncSource {
  connected: boolean | null;
  syncing: boolean;
  lastSynced: Date | null;
  sync: (days?: number) => Promise<unknown>;
}

const FRESH_WINDOW_MS = 15 * 60 * 1000;

/**
 * Auto-sync Strava for runs and COROS for readiness (both throttled to 15 min)
 * once each reports as connected. Called once from AppShell
 * (src/App.tsx), which stays mounted for the life of the session, so sync fires
 * regardless of which tab is active — previously this lived in DailyScreen alone, so
 * leaving the Daily tab killed the only sync trigger and other screens (e.g. Coach) were
 * stuck reading whatever was last cached.
 *
 * The mount-time effects below only fire once per app *launch* (when `connected` first
 * flips true), which isn't enough for an installed PWA: reopening it from the app
 * switcher resumes the existing page instead of remounting it, so a session left running
 * since this morning would never pick up a run uploaded later in the day, or a sleep
 * score COROS finalizes after you get up. The visibilitychange/focus listener re-syncs
 * whenever the app comes back to the foreground and the last sync is stale, independent
 * of any remount.
 */
export function useAutoSync(strava: SyncSource, readiness: SyncSource) {
  const stravaRef = useRef(strava);
  stravaRef.current = strava;
  const readinessRef = useRef(readiness);
  readinessRef.current = readiness;

  // Readiness is a flat 14-day pull: COROS caps the HRV window at 7 days anyway,
  // and there is no equivalent of Strava's "first sync grabs everything" case.
  useEffect(() => {
    if (readiness.connected === true) {
      readiness.sync(14).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readiness.connected, readiness.sync]);

  useEffect(() => {
    if (strava.connected === true) {
      // First sync ever on this device pulls the full plan-to-date window (up to
      // Strava's 90-day cap) so weekly volume/pace history isn't stuck at "just today's
      // run" after connecting. Later auto-syncs only need a narrow catch-up window —
      // anything already fetched stays merged into the local cache regardless.
      const isFirstSync = !strava.lastSynced;
      const fifteenMinAgo = Date.now() - FRESH_WINDOW_MS;
      if (isFirstSync || strava.lastSynced!.getTime() < fifteenMinAgo) {
        strava.sync(isFirstSync ? 90 : 7).catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strava.connected, strava.sync, strava.lastSynced]);

  useEffect(() => {
    const trySync = () => {
      if (document.visibilityState !== 'visible') return;
      const s = stravaRef.current;
      if (s.connected === true && (!s.lastSynced || Date.now() - s.lastSynced.getTime() > FRESH_WINDOW_MS)) {
        s.sync(7).catch(() => {});
      }
      const r = readinessRef.current;
      if (r.connected === true && (!r.lastSynced || Date.now() - r.lastSynced.getTime() > FRESH_WINDOW_MS)) {
        r.sync(14).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', trySync);
    window.addEventListener('focus', trySync);
    return () => {
      document.removeEventListener('visibilitychange', trySync);
      window.removeEventListener('focus', trySync);
    };
  }, []);
}
