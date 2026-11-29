-- Dynamically-registered OAuth clients.
--
-- COROS has no developer portal: its MCP endpoint advertises an RFC 7591
-- registration_endpoint, so STRIDE registers itself the first time someone
-- connects and reuses that client forever after. There is nothing to paste into
-- Vercel, but the credentials must outlive a serverless invocation, so they land
-- here rather than in memory.
--
-- Keyed by (issuer, redirect_uri) because a registration is only valid for the
-- redirect URIs it was registered with — production and a preview deployment
-- each register their own client.
--
-- client_secret is encrypted with TOKEN_ENCRYPTION_KEY, same as oauth_connections.
create table if not exists oauth_clients (
  issuer text not null,
  redirect_uri text not null,
  client_id text not null,
  client_secret text,            -- encrypted; null for a public client
  registered_at timestamptz not null default now(),
  primary key (issuer, redirect_uri)
);

-- No policies: the client can never read these; the server uses the service role.
alter table oauth_clients enable row level security;
