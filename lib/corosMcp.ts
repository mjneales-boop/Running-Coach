/**
 * Minimal COROS MCP client.
 *
 * COROS exposes no REST API. Its self-service route is an MCP server at
 * https://mcp.coros.com/mcp speaking JSON-RPC over "streamable HTTP", guarded by
 * ordinary OAuth 2.0. Two consequences shape this file:
 *
 *   - There is no developer portal. The authorization server advertises an
 *     RFC 7591 `registration_endpoint`, so STRIDE registers itself on first use
 *     and stores the resulting client in `oauth_clients`. Nothing to configure.
 *   - A streamable-HTTP response may be a JSON body OR an SSE stream carrying
 *     the same envelope, and the server decides which. Both are handled.
 *
 * Deliberately hand-rolled rather than pulling in @modelcontextprotocol/sdk:
 * this needs one session and four read-only tool calls inside a serverless
 * function, and the SDK's transports assume a longer-lived process.
 */
import { encrypt, decrypt } from './crypto.js';
import { readRpcEnvelope, flattenToolText, type RpcEnvelope } from './corosParse.js';
import { codeVerifierFor, codeChallengeFor } from './oauthState.js';
import { createClient } from '@supabase/supabase-js';

// mcp.coros.com routes to a regional host (mcpus / mcpeu / mcpcn). Discovery
// follows wherever it lands, so the region is normally automatic; COROS_MCP_URL
// pins it for an account whose region the router gets wrong.
export const MCP_URL = process.env.COROS_MCP_URL ?? 'https://mcp.coros.com/mcp';
const MCP_ORIGIN = new URL(MCP_URL).origin;
const DISCOVERY_URL = `${MCP_ORIGIN}/.well-known/oauth-authorization-server`;
// RFC 8707 resource indicator. The value is the one the protected-resource
// metadata states, which is the MCP endpoint itself (…/mcp) rather than the
// bare origin — sending the origin is a different resource and gets rejected.
const RESOURCE_METADATA_URL = `${MCP_ORIGIN}/.well-known/oauth-protected-resource/mcp`;
const PROTOCOL_VERSION = '2025-06-18';
const SCOPES = 'openid mcp.tools offline_access';

const admin = createClient(
  process.env.SUPABASE_URL ?? '',
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  revocation_endpoint?: string;
}

let discoveryCache: Discovery | null = null;
let resourceCache: string | null = null;

/** The `resource` to send with authorize and token requests (RFC 8707). */
export async function discoverResource(): Promise<string> {
  if (resourceCache) return resourceCache;
  try {
    const res = await fetch(RESOURCE_METADATA_URL, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const meta = (await res.json()) as { resource?: string };
      if (meta.resource) {
        resourceCache = meta.resource;
        return resourceCache;
      }
    }
  } catch {
    /* fall through to the endpoint URL below */
  }
  // The MCP endpoint is its own canonical resource identifier.
  resourceCache = MCP_URL;
  return resourceCache;
}

export async function discover(): Promise<Discovery> {
  if (discoveryCache) return discoveryCache;
  const res = await fetch(DISCOVERY_URL, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`COROS discovery failed: HTTP ${res.status}`);
  const d = (await res.json()) as Discovery;
  if (!d.authorization_endpoint || !d.token_endpoint) throw new Error('COROS discovery is missing endpoints');
  discoveryCache = d;
  return d;
}

export interface OAuthClient {
  clientId: string;
  clientSecret?: string;
}

/**
 * The OAuth client for this deployment's redirect URI.
 *
 * Order of preference: an explicitly configured client (so a pre-registered one
 * can be pinned via env), then one already registered for this redirect URI,
 * then a fresh dynamic registration. A registration is only valid for the
 * redirect URIs it was made with, so the row is keyed by redirect URI and a
 * preview deployment registers its own.
 */
export async function getOrRegisterClient(redirectUri: string): Promise<OAuthClient> {
  if (process.env.COROS_CLIENT_ID) {
    return { clientId: process.env.COROS_CLIENT_ID, clientSecret: process.env.COROS_CLIENT_SECRET };
  }

  const { issuer, registration_endpoint } = await discover();

  const { data: existing, error: readErr } = await admin
    .from('oauth_clients')
    .select('client_id, client_secret')
    .eq('issuer', issuer)
    .eq('redirect_uri', redirectUri)
    .maybeSingle();
  if (readErr) {
    // The registered client has nowhere to live until 0006 is applied, and
    // "Could not find the table 'public.oauth_clients'" in a toast is not
    // something anyone can act on. Say which migration is missing.
    if (readErr.code === 'PGRST205' || readErr.code === '42P01') {
      throw new Error('COROS needs the oauth_clients table — apply supabase/migrations/0006_oauth_clients.sql');
    }
    throw readErr;
  }
  if (existing) {
    return {
      clientId: existing.client_id as string,
      clientSecret: existing.client_secret ? decrypt(existing.client_secret as string) : undefined,
    };
  }

  if (!registration_endpoint) {
    throw new Error('COROS advertises no registration endpoint and COROS_CLIENT_ID is not set');
  }

  const res = await fetch(registration_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: 'STRIDE',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_post',
      scope: SCOPES,
    }),
  });
  if (!res.ok) {
    throw new Error(`COROS client registration failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  const reg = (await res.json()) as { client_id?: string; client_secret?: string };
  if (!reg.client_id) throw new Error('COROS registration returned no client_id');

  const { error: writeErr } = await admin.from('oauth_clients').upsert(
    {
      issuer,
      redirect_uri: redirectUri,
      client_id: reg.client_id,
      client_secret: reg.client_secret ? encrypt(reg.client_secret) : null,
    },
    { onConflict: 'issuer,redirect_uri' },
  );
  if (writeErr) throw writeErr;

  return { clientId: reg.client_id, clientSecret: reg.client_secret };
}

/** `https://<host>/api/coros/callback`, or COROS_REDIRECT_URI when pinned. */
export function redirectUriFor(host: string | undefined): string {
  if (process.env.COROS_REDIRECT_URI) return process.env.COROS_REDIRECT_URI;
  if (!host) throw new Error('cannot derive the COROS redirect URI: no request host');
  const proto = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
  return `${proto}://${host}/api/coros/callback`;
}

export async function buildAuthorizeUrl(redirectUri: string, state: string): Promise<string> {
  const { authorization_endpoint } = await discover();
  const { clientId } = await getOrRegisterClient(redirectUri);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: SCOPES,
    state,
    // Both required by the MCP authorization spec. The authorize endpoint
    // accepts a request without them, then rejects the flow after sign-in with
    // a bare "Invalid request", so their absence is invisible until too late.
    code_challenge: codeChallengeFor(state),
    code_challenge_method: 'S256',
    resource: await discoverResource(),
  });
  return `${authorization_endpoint}?${params}`;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix SECONDS, matching tokenStore
}

function toTokenSet(raw: Record<string, unknown>): TokenSet {
  const access = raw.access_token;
  const refresh = raw.refresh_token;
  if (typeof access !== 'string' || typeof refresh !== 'string') {
    throw new Error('COROS token response is missing access_token or refresh_token');
  }
  // 30 days per the COROS docs, but trust the response and fall back only if absent.
  const expiresIn = typeof raw.expires_in === 'number' ? raw.expires_in : 30 * 86_400;
  return {
    accessToken: access,
    refreshToken: refresh,
    expiresAt: Math.floor(Date.now() / 1000) + expiresIn,
  };
}

async function postToken(body: URLSearchParams, redirectUri: string): Promise<TokenSet> {
  const { token_endpoint } = await discover();
  const { clientId, clientSecret } = await getOrRegisterClient(redirectUri);
  body.set('client_id', clientId);
  if (clientSecret) body.set('client_secret', clientSecret);
  body.set('resource', await discoverResource());

  const res = await fetch(token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  if (!res.ok) {
    throw new Error(`COROS token request failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  return toTokenSet((await res.json()) as Record<string, unknown>);
}

export function exchangeCode(code: string, state: string, redirectUri: string): Promise<TokenSet> {
  return postToken(
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      // Recomputed from the state, never stored — see codeVerifierFor.
      code_verifier: codeVerifierFor(state),
    }),
    redirectUri,
  );
}

export function refreshTokens(refreshToken: string, redirectUri: string): Promise<TokenSet> {
  // Refresh tokens rotate on every use (180-day validity), so the new one must
  // be persisted or the connection dies at the next refresh.
  return postToken(
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    redirectUri,
  );
}

// ---------- JSON-RPC over streamable HTTP ----------

export class McpSession {
  private sessionId: string | null = null;
  private nextId = 1;

  constructor(private readonly accessToken: string) {}

  private async send(method: string, params: unknown, notification = false): Promise<RpcEnvelope | null> {
    const id = this.nextId++;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': PROTOCOL_VERSION,
    };
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;

    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(
        notification ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params },
      ),
    });

    const returned = res.headers.get('mcp-session-id');
    if (returned) this.sessionId = returned;

    if (res.status === 401) throw new Error('COROS rejected the access token');
    if (!res.ok) {
      throw new Error(`COROS MCP ${method} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    }
    if (notification) return null;

    const env = readRpcEnvelope(await res.text(), res.headers.get('content-type') ?? '', id);
    if (env?.error) throw new Error(`COROS MCP ${method} error ${env.error.code}: ${env.error.message}`);
    return env;
  }

  async open(): Promise<void> {
    await this.send('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'stride', version: '1.0' },
    });
    // Best-effort: a stateless server may not expect it, and failing the whole
    // sync over a notification it ignored would be worse than carrying on.
    try {
      await this.send('notifications/initialized', {}, true);
    } catch {
      /* ignore */
    }
  }

  /** Calls a tool and flattens its content blocks to plain text. */
  async callTool(name: string, args: Record<string, unknown> = {}): Promise<string> {
    const env = await this.send('tools/call', { name, arguments: args });
    return flattenToolText(env?.result);
  }
}
