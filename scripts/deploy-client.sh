#!/usr/bin/env bash
# Build the COMMITTED client (clean git worktree, so in-progress edits never ship) and deploy to Vercel.
# Usage: scripts/deploy-client.sh [--prod]   (default: preview)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; W=/var/tmp/gtbuild
rm -rf "$W"; git -C "$ROOT" worktree prune; git -C "$ROOT" worktree add -f "$W" HEAD >/dev/null
ln -s "$ROOT/node_modules" "$W/node_modules"; [ -d "$ROOT/client/node_modules" ] && ln -s "$ROOT/client/node_modules" "$W/client/node_modules"
(cd "$W/client" && npx vite build)
cd "$W/client/dist"
rm -f campus/terrain.bin campus/shells.idx.bin campus/shells.pos.bin campus/trees_preview*.png   # raw fallbacks; packed versions ship
mkdir -p api && cp ../api-menu.mjs api/menu.mjs   # serverless dining-menu proxy
# Vercel compresses only allowlisted MIME types; .bin (application/octet-stream) is served as stored. The big buffers are
# therefore pre-compressed (*.enc.bin = gzip inside, unpacked by the client; pack_campus.py), so they are sent as plain
# octet-stream with no Content-Encoding, and nothing double-compresses them. JSON/JS/CSS are compressed by Vercel.
cat > vercel.json <<'J'
{"rewrites":[{"source":"/ingest/static/:path*","destination":"https://us-assets.i.posthog.com/static/:path*"},{"source":"/ingest/:path*","destination":"https://us.i.posthog.com/:path*"}],"headers":[{"source":"/campus/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=3600, stale-while-revalidate=86400"}]},{"source":"/campus/(.*\\.bin)","headers":[{"key":"Content-Type","value":"application/octet-stream"}]},{"source":"/landing/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=3600, stale-while-revalidate=86400"}]},{"source":"/assets/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=31536000, immutable"}]}]}
J
for f in campus/shells.enc.bin campus/terrain.enc.bin campus/buildings2.enc.bin; do [ "$(head -c2 "$f" | od -An -tx1 | tr -d ' ')" = 1f8b ] || { echo "$f is not pre-compressed: run scripts/pack_campus.py" >&2; exit 1; }; done
vercel deploy ${1:-} --yes --project gorgetown --token "${VERCEL_TOKEN:-dummy}"   # the sandbox proxy injects the real token
