#!/usr/bin/env bash
# Build the client and deploy to the `gorgetown` Vercel project (production).
set -euo pipefail
cd "$(dirname "$0")/.."
npm -w client run build
cd client/dist
cat > vercel.json <<'J'
{"headers":[{"source":"/campus/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=3600, stale-while-revalidate=86400"}]},{"source":"/assets/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=31536000, immutable"}]}]}
J
vercel deploy --prod --yes --project gorgetown ${VERCEL_TOKEN:+--token "$VERCEL_TOKEN"}
