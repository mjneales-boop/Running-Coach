import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyUser } from '../../lib/verifyUser.js';
import { signState } from '../../lib/oauthState.js';
import { buildAuthorizeUrl, redirectUriFor } from '../../lib/corosMcp.js';

// Called via fetch WITH the Supabase Bearer token (see useCoros.connect), so we
// know which user is connecting. Returns the COROS authorize URL as JSON — the
// client then navigates to it. The user id rides along in a signed `state`,
// which the callback verifies.
//
// Unlike Strava there is no pre-registered app: the first call through here
// registers STRIDE with COROS for this deployment's redirect URI and caches the
// client, so the first connect is a little slower than the rest.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  res.setHeader('Cache-Control', 'no-store');
  try {
    const redirectUri = redirectUriFor(req.headers.host);
    const url = await buildAuthorizeUrl(redirectUri, signState(user.id, 'coros'));
    res.json({ url });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
