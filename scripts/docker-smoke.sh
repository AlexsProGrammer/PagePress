#!/usr/bin/env bash
# PagePress v0.0.40 - 2026-12-31
# Builds the image, starts it, creates the first user, publishes a page and reads it. Then it starts
# a new container with the same data and reads again. Needs Docker and Node. Run from anywhere
set -euo pipefail
cd "$(dirname "$0")/.."

work="$(mktemp -d)"
export PAGEPRESS_DATA_DIR="$work/data"   # does not exist yet, as on an empty server
export PAGEPRESS_PORT="${SMOKE_PORT:-3900}"
export PAGEPRESS_BIND=127.0.0.1
export PAGEPRESS_IMAGE=pagepress:smoke
export COOKIE_SECRET=smoke-test-secret-0123456789abcdef
export SETUP_TOKEN=smoke-setup-token
compose=(docker compose -p pagepress-smoke)

cleanup() {
  status=$?
  [ "$status" -eq 0 ] || "${compose[@]}" logs --tail 80 || true
  # The files belong to the user in the container
  "${compose[@]}" run --rm --no-deps --entrypoint sh pagepress -c 'rm -rf /app/data/*' >/dev/null 2>&1 || true
  "${compose[@]}" down --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$work" 2>/dev/null || true
}
trap cleanup EXIT

base="http://127.0.0.1:$PAGEPRESS_PORT"

"${compose[@]}" build
"${compose[@]}" up -d --wait
node scripts/docker-smoke.mjs setup "$base" "$work/state.json"
"${compose[@]}" exec -T -u node pagepress node dist/scripts/backup.js

"${compose[@]}" down
"${compose[@]}" up -d --wait
node scripts/docker-smoke.mjs verify "$base" "$work/state.json"
echo "Docker smoke test passed"
