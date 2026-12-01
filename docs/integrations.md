# Workspace API and MCP

Workspace owners and admins can create keys at **API & MCP** (`/integrations`).
The UI offers 30, 60 or 90 days (default: 30). The API accepts whole days from
1 to 90. Existing keys are never extended. Copy the token at creation; only its
SHA-256 hash is stored. Revocation takes effect on subsequent authenticated requests.
Use HTTPS and never put a token in a URL, source control, screenshots or prompts.
Keys belong to the workspace, not their creator, and remain valid until expiry,
revocation or workspace deletion. Review keys when team members leave.

Apply migrations and regenerate Prisma before starting the new web version:

```sh
npm run db:migrate
npm run db:generate
```

The additive migration only creates `ServiceKey`; it does not change campaigns,
authentication providers or worker behavior. `REDIS_URL` is required for service
requests. Each key allows 120 requests per fixed 60-second window. Redis failures
reject requests with 503 instead of disabling the limiter.

## MCP clients

Connect to `https://YOUR-DOMAIN/api/mcp` using Streamable HTTP and a custom header:

```text
Authorization: Bearer <service-key>
```

There is no OAuth server, dynamic client registration or token in the URL.
In Claude, use **No authentication** plus this custom request header **only if
your client offers request headers**. Clients requiring OAuth are not supported.
Never switch to public access to work around a client limitation.

Tools are exposed only when the service key has the corresponding scope:

**`campaigns:read`**
- `list_campaigns`: up to 100 compact campaign summaries, newest first.
- `get_campaign` with `{ "id": "..." }`: settings and ordered tracked links.
- `get_campaign_stats` with `{ "id": "..." }`: aggregate send outcomes and raw link requests.
- `get_campaign_delivery_report` with `{ "id": "..." }`: comment totals, DM and public-reply delivery counts, status breakdown and raw link clicks.
- `get_recent_comments` with optional `instagramAccountId`, `campaignId` and `limit`: recent comments recorded by campaign processing. This is not a feed of every comment on Instagram.

**`campaigns:write`**
- `create_campaign`: creates a campaign inactive by default; it does not send a message.
- `duplicate_campaign`: creates an inactive copy with fresh tracking links.
- `update_campaign`: updates only the supplied campaign fields.
- `set_campaign_active`: explicitly activates or pauses a campaign. Activation enables its configured automation, so use deliberately.

**`instagram:read`**
- `list_instagram_conversations`: recent DM conversations for a connected account.
- `get_conversation_messages`: recent messages in one conversation.
- `list_instagram_posts`: bounded recent post listing.

**`operations:read`**
- `get_worker_health`: sanitized DM-worker heartbeat status.
- `get_recent_delivery_errors`: recent workspace-scoped DM/public-reply and webhook failures.

Instagram tools use the connected account's configured provider. `get_recent_comments`
returns comments that OpenReply has stored while processing campaign triggers, not
an unrestricted Instagram comments feed. Worker health omits hostnames, process IDs
and cross-workspace alerts. All tools are workspace-scoped; account tokens are never
returned. There is deliberately no `instagram:send` scope or MCP message-sending tool.
Public replies and DMs are not sent by these new read tools.

New keys can be assigned all four independent scopes. Existing keys retain their
current permissions until an administrator changes their stored scopes or creates
a replacement key. Campaign writes require `campaigns:write`; reading Instagram
requires `instagram:read`; operational monitoring requires `operations:read`.

## REST

Use the same Bearer header:

```text
GET /api/v1/campaigns
GET /api/v1/campaigns?id=<campaign-id>
GET /api/v1/campaigns?id=<campaign-id>&stats=1
```

Responses use `{ "data": ... }`. Lists are capped at 100; pagination is not yet
provided. Detail responses use an explicit safe projection: no provider tokens,
report-share secrets, recipient logs or account relations. A campaign outside
the key's workspace returns 404. Invalid/expired/revoked keys return 401, missing
scope returns 403, rate limits return 429. Results are `Cache-Control: no-store`.

Admin key management uses session authentication at `/api/integrations/keys`:
GET lists metadata (never hashes/tokens), POST creates a key, DELETE with `?id=`
revokes it. A supplied Origin must match `NEXTAUTH_URL` (or the request origin).
JSON request bodies are bounded to 64 KiB including streamed/chunked requests.

## Verification

`npm test` includes mocked authentication, tool permission and tool-handler tests. Set `TEST_DATABASE_URL`
to a disposable local PostgreSQL database to also exercise full migrations,
workspace isolation, deterministic link ordering and fixed key expiration.
The DB suites create and remove their own schemas.

For actual HTTP verification, migrate a **disposable local** database, start
the web app with that `DATABASE_URL`, local `REDIS_URL` and loopback
`NEXTAUTH_URL`, then run:

```sh
TEST_BASE_URL=http://127.0.0.1:3317 \
TEST_DATABASE_URL=postgresql://postgres:local-test@127.0.0.1:54456/postgres \
npx tsx scripts/verify-readonly-integrations.ts
```

The script refuses non-loopback URLs, creates dummy fixtures and keys, and
removes its test user/workspace in `finally`. It must never run against a real
deployment, including one tunneled through localhost. No Meta messages are sent.
