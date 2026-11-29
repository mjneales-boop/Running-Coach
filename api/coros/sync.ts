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

  // Local-time "today" is what the readiness map is keyed by everywhere else in
  // the app; COROS reports against the account's own timezone, which is the
  // athlete's, so these agree.
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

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

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    data,
    days,
    dates: Object.keys(data).sort(),
    ...(Object.keys(failures).length ? { failures } : {}),
    ...(debug ? { raw } : {}),
  });
}
