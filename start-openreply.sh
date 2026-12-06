#!/usr/bin/env bash
# Creates .env (once, with fresh random secrets) and starts OpenReply on Kiri.
set -euo pipefail
cd "$(dirname "$0")"
PUB="${PUBLIC_URL:-http://localhost:3100}"

if [ ! -f .env ]; then
  umask 077
  cat > .env <<EOF
NEXTAUTH_URL=$PUB
NEXTAUTH_SECRET=$(openssl rand -base64 32)
CRON_SECRET=$(openssl rand -hex 24)
ENCRYPTION_KEY=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 16)
WEBHOOK_VERIFY_TOKEN=$(openssl rand -hex 16)

# Login emails (magic links). Fill ONE of these, see OPENREPLY-SETUP.md
EMAIL_SERVER=
RESEND_API_KEY=
EMAIL_FROM=OpenReply <login@example.com>
# Only these addresses can sign in. Set this BEFORE exposing the public URL.
ALLOWED_EMAILS=

# Meta app (filled later, see OPENREPLY-SETUP.md)
META_GRAPH_API_VERSION=v25.0
INSTAGRAM_APP_ID=
INSTAGRAM_APP_SECRET=
FACEBOOK_APP_SECRET=
META_APP_ID=
META_LOGIN_CONFIG_ID=
EOF
  chmod 600 .env
  echo ".env created (secrets generated, back it up: losing ENCRYPTION_KEY means reconnecting every account)"
else
  echo ".env already exists, keeping it"
fi

kiri build-with kiri 2>&1 | tail -2 || true
docker compose -f docker-compose.kiri.yml up -d --build 2>&1 | tail -15
echo -n "waiting for web"
for _ in $(seq 1 60); do
  c=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3100/api/health || true)
  [ "$c" != "000" ] && { echo " up (health=$c)"; break; }; echo -n "."; sleep 5
done
curl -s http://127.0.0.1:3100/api/health; echo
docker compose -f docker-compose.kiri.yml ps --format "table {{.Service}}\t{{.Status}}"
