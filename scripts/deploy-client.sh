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
cat > vercel.json <<'J'
{"headers":[{"source":"/campus/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=3600, stale-while-revalidate=86400"}]},{"source":"/assets/(.*)","headers":[{"key":"Cache-Control","value":"public, max-age=31536000, immutable"}]}]}
J
vercel deploy ${1:-} --yes --project gorgetown --token "${VERCEL_TOKEN:-dummy}"   # the sandbox proxy injects the real token
