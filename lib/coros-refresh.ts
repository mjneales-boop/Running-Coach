import { getConnection, saveConnection, deleteConnection } from './tokenStore.js';
import { refreshTokens } from './corosMcp.js';

/** Returns a valid COROS access token for the user, refreshing (and
 *  re-persisting, since refresh tokens rotate) if it expires within 5 minutes.
 *  Deletes the connection and returns null if the refresh fails. */
export async function ensureValidCorosToken(uid: string, redirectUri: string): Promise<string | null> {
  const conn = await getConnection(uid, 'coros');
  if (!conn) return null;

  const nowSec = Date.now() / 1000;
  // Wider than Strava's 60s: an MCP sync makes several calls on one token, and
  // a token that expires mid-sync fails halfway with partial data written.
  if (conn.expiresAt - nowSec >= 300) return conn.accessToken;

  try {
    const next = await refreshTokens(conn.refreshToken, redirectUri);
    await saveConnection(uid, 'coros', next);
    return next.accessToken;
  } catch {
    await deleteConnection(uid, 'coros');
    return null;
  }
}
