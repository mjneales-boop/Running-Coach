import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyState } from '../../lib/oauthState.js';
import { saveConnection } from '../../lib/tokenStore.js';
import { exchangeCode, redirectUriFor } from '../../lib/corosMcp.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { code, state, error, error_description, error_uri } = req.query;

  if (error) {
    // A bare `error` code is almost useless to whoever is holding the phone —
    // COROS returns "Invalid request" with the reason in error_description, so
    // forward whatever detail came with it.
    const detail = [error_description, error, error_uri].filter(Boolean).map(String);
    return res.redirect(`/?coros_error=${encodeURIComponent(detail.join(' · ').slice(0, 300))}`);
  }

  // Signed state carries + authenticates the connecting user's id (CSRF guard).
  const stateStr = typeof state === 'string' ? state : null;
  const uid = stateStr ? verifyState(stateStr, 'coros') : null;
  if (!uid || !stateStr) return res.status(400).send('Invalid state parameter');
  if (!code || typeof code !== 'string') return res.status(400).send('Missing code');

  try {
    // Must be byte-identical to the redirect_uri sent to /authorize, or the
    // exchange is rejected.
    const redirectUri = redirectUriFor(req.headers.host);
    // The PKCE verifier is derived from the state, so the exact string COROS
    // handed back has to go in — not a re-signed one.
    const tokens = await exchangeCode(code, stateStr, redirectUri);
    await saveConnection(uid, 'coros', tokens);
    res.redirect('/?coros_connected=1');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.redirect(`/?coros_error=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}
