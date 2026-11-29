import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import storage from '../lib/storage';
import { STORAGE_UPDATED_EVENT } from './useStorage';
import { authFetch } from '../lib/authFetch';
import type { ReadinessEntry } from '../types';

type ReadinessMap = Record<string, ReadinessEntry>;

interface MetricOutcome {
  /** The tool call returned text. */
  ok: boolean;
  chars: number;
  /** How many dates came out of it after parsing. */
  parsed: number;
}

interface CorosSyncResponse {
  data: ReadinessMap;
  days: number;
  today: string;
  dates: string[];
  metrics?: Record<string, MetricOutcome>;
  /** Per-metric errors — one unavailable metric does not fail the sync. */
  failures?: Record<string, string>;
}

/**
 * One line naming what each metric did, for the message under the Settings row.
 * "no data" and "didn't parse" need opposite fixes, so they are never merged.
 */
function describeOutcome(metrics?: Record<string, MetricOutcome>, failures?: Record<string, string>): string | null {
  const notes: string[] = [];
  for (const name of ['sleep', 'hrv', 'rhr', 'recovery']) {
    if (failures?.[name]) notes.push(`${name}: call failed`);
    else if (!metrics?.[name]?.ok) notes.push(`${name}: not called`);
    else if (metrics[name].parsed === 0) {
      notes.push(metrics[name].chars === 0 ? `${name}: no data` : `${name}: didn't parse`);
    }
  }
  return notes.length ? `COROS — ${notes.join(', ')}` : null;
}

interface UseCoros {
  connected: boolean | null;
  /** Between the click and the redirect to COROS — the authorize call has to
   *  register the OAuth client on its first run, so this is not instant. */
  connecting: boolean;
  syncing: boolean;
  lastSynced: Date | null;
  lastError: string | null;
  sync: (days?: number) => Promise<ReadinessMap>;
  connect: () => void;
  disconnect: () => Promise<void>;
}

const CorosContext = createContext<UseCoros | null>(null);

// Single instance lives in CorosProvider (mounted once at the app root) so every
// screen reads the same connection/sync state, rather than each screen holding an
// independent copy that only syncs while that screen is mounted.
export function CorosProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    authFetch('/api/coros/status')
      .then((r) => r.json())
      .then(({ connected: c }: { connected: boolean }) => setConnected(c))
      .catch(() => setConnected(false));

    // Handle return from the OAuth callback.
    const params = new URLSearchParams(window.location.search);
    if (params.get('coros_connected') === '1') {
      window.history.replaceState({}, '', window.location.pathname);
      setConnected(true);
    }
    if (params.get('coros_error')) {
      setLastError(decodeURIComponent(params.get('coros_error')!));
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const sync = useCallback(async (days = 14): Promise<ReadinessMap> => {
    setSyncing(true);
    setLastError(null);

    try {
      // The athlete's local date, not the server's: this runs in UTC on Vercel,
      // and the readiness map is keyed by the browser's local day.
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const res = await authFetch(`/api/coros/sync?days=${days}&today=${today}`);
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }

      const { data, metrics, failures }: CorosSyncResponse = await res.json();

      // COROS values go UNDER anything hand-logged for the same day: if the
      // athlete typed a number, that is the one they meant.
      let existing: ReadinessMap = {};
      const cur = await storage.get('marathon-readiness');
      if (cur?.value) {
        try { existing = JSON.parse(cur.value) as ReadinessMap; } catch { /* corrupt cache — start clean */ }
      }

      const merged: ReadinessMap = { ...existing };
      for (const [day, vals] of Object.entries(data)) {
        merged[day] = { ...vals, ...(existing[day] ?? {}) };
      }

      await storage.set('marathon-readiness', JSON.stringify(merged));
      window.dispatchEvent(
        new CustomEvent(STORAGE_UPDATED_EVENT, { detail: { key: 'marathon-readiness' } }),
      );

      setLastSynced(new Date());
      // A partial sync is a success with a caveat, not a failure — surface the
      // caveat rather than throwing away three metrics because one was missing.
      setLastError(describeOutcome(metrics, failures));
      return merged;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLastError(msg);
      throw e;
    } finally {
      setSyncing(false);
    }
  }, []);

  const connect = useCallback(async () => {
    setConnecting(true);
    setLastError(null);
    try {
      const res = await authFetch('/api/coros/authorize');
      const { url, error } = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (url) {
        window.location.href = url;
        return; // leave `connecting` set: the page is navigating away
      }
      setLastError(error ?? `Could not start the COROS connection (HTTP ${res.status})`);
    } catch (e) {
      setLastError(e instanceof Error ? e.message : 'Could not start the COROS connection');
    }
    setConnecting(false);
  }, []);

  const disconnect = useCallback(async () => {
    await authFetch('/api/coros/status', { method: 'POST' });
    setConnected(false);
    setLastSynced(null);
  }, []);

  const value: UseCoros = { connected, connecting, syncing, lastSynced, lastError, sync, connect, disconnect };
  return <CorosContext.Provider value={value}>{children}</CorosContext.Provider>;
}

export function useCoros(): UseCoros {
  const ctx = useContext(CorosContext);
  if (!ctx) throw new Error('useCoros must be used within a CorosProvider');
  return ctx;
}
