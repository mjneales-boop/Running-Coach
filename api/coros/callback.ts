import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyState } from '../../lib/oauthState.js';
import { saveConnection } from '../../lib/tokenStore.js';
import { exchangeCode, redirectUriFor } from '../../lib/corosMcp.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { code, state, error } = req.query;

  if (error) {
    return res.redirect(`/?coros_error=${encodeURIComponent(String(error))}`);
  }

  // Signed state carries + authenticates the connecting user's id (CSRF guard).
  const uid = typeof state === 'string' ? verifyState(state, 'coros') : null;
  if (!uid) return res.status(400).send('Invalid state parameter');
  if (!code || typeof code !== 'string') return res.status(400).send('Missing code');

  try {
    // Must be byte-identical to the redirect_uri sent to /authorize, or the
    // exchange is rejected.
    const redirectUri = redirectUriFor(req.headers.host);
    const tokens = await exchangeCode(code, redirectUri);
    await saveConnection(uid, 'coros', tokens);
    res.redirect('/?coros_connected=1');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.redirect(`/?coros_error=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}
