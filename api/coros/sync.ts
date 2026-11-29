import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyUser } from '../../lib/verifyUser.js';
import { ensureValidCorosToken } from '../../lib/coros-refresh.js';
import { McpSession, redirectUriFor } from '../../lib/corosMcp.js';
import { buildReadiness } from '../../lib/corosParse.js';

/**
 * Pulls readiness out of COROS and returns it as a date-keyed map, exactly like
 * the Oura sync it replaces: the client merges it over anything hand-logged and
 * persists. Nothing is written server-side.
 *
 * Four tools, one session. They are called in sequence rather than in parallel
 * because they share one MCP session and the server assigns its id on the
 * initialize response.
 *
 * COROS caps the HRV window at 7 days per call, so a longer `days` is honoured
 * for sleep and resting HR and silently narrowed for HRV. `?debug=1` returns the
 * raw tool text next to the parse — the health tools answer in prose, so that is
 * the only way to check the parsers in lib/corosParse.ts against real output.
 */
const HRV_MAX_DAYS = 7;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const redirectUri = redirectUriFor(req.headers.host);
  const token = await ensureValidCorosToken(user.id, redirectUri);
  if (!token) return res.status(401).json({ error: 'Not connected' });

  const days = Math.min(90, Math.max(1, Number(req.query.days ?? 14)));
  const debug = req.query.debug === '1';

  // "Today" has to be the ATHLETE's today. This function runs in UTC, and
  // useReadiness keys the map by the browser's local date, so deriving it here
  // put the recovery score on 2026-11-29 for someone whose calendar said the
  // 30th — the card looks up the local key, finds nothing, and shows an em
  // dash. In Australia that is wrong for eleven hours out of every twenty-four.
  // The client sends its own date; this only falls back when it did not.
  const sent = typeof req.query.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.today)
    ? req.query.today
    : null;
  const todayKey = sent ?? new Date().toISOString().slice(0, 10);

  const raw: Record<string, string> = {};
  const failures: Record<string, string> = {};

  try {
    const mcp = new McpSession(token);
    await mcp.open();

    const calls: [keyof typeof raw, string, Record<string, unknown>][] = [
      ['sleep', 'querySleepOverview', { days }],
      ['hrv', 'querySleepHrv', { days: Math.min(HRV_MAX_DAYS, days) }],
      ['rhr', 'queryRestingHeartRate', { days }],
      ['recovery', 'queryRecoveryStatus', {}],
    ];

    for (const [key, tool, args] of calls) {
      // One unavailable metric must not cost the other three: a watch that does
      // not measure HRV should still deliver sleep and resting heart rate.
      try {
        raw[key] = await mcp.callTool(tool, args);
      } catch (e) {
        failures[key] = e instanceof Error ? e.message : String(e);
      }
    }
  } catch (e) {
    return res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }

  if (!Object.keys(raw).length) {
    return res.status(502).json({ error: 'every COROS tool call failed', failures });
  }

  const data = buildReadiness(raw, todayKey);

  // Per-metric outcome, so a sync that writes nothing can say WHY: the tool
  // call failed, or it answered and nothing in the answer parsed. Without this
  // the two are indistinguishable from the outside, and they need opposite fixes.
  const countOf = (field: 'sleep' | 'hrv' | 'rhr' | 'score') =>
    Object.values(data).filter((e) => e[field] != null).length;
  const metrics = {
    sleep: { ok: raw.sleep != null, chars: raw.sleep?.length ?? 0, parsed: countOf('sleep') },
    hrv: { ok: raw.hrv != null, chars: raw.hrv?.length ?? 0, parsed: countOf('hrv') },
    rhr: { ok: raw.rhr != null, chars: raw.rhr?.length ?? 0, parsed: countOf('rhr') },
    recovery: { ok: raw.recovery != null, chars: raw.recovery?.length ?? 0, parsed: countOf('score') },
  };

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    data,
    days,
    today: todayKey,
    dates: Object.keys(data).sort(),
    metrics,
    ...(Object.keys(failures).length ? { failures } : {}),
    ...(debug ? { raw } : {}),
  });
}
