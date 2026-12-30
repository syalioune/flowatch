#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
#
# check-image-brand.sh <image> — verify how a BUILT Flowatch image serves the
# deployment configuration (Story 41.2, ADR-013):
#   1. shipped default: 200, Cache-Control: no-cache, same bytes as the repo file;
#      the three shipped assets answer 200 as image/svg+xml (Story 41.4)
#   2. company mount: the mounted file is served, and an edit is served too
#   3. mount without the file: a real 404, while the app itself still answers
#
# Needs docker and curl. Exits non-zero and names the failing case.

set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: $0 <image>" >&2
  exit 2
fi
image="$1"
repo_root="$(cd "$(dirname "$0")/../.." && pwd)"
shipped="$repo_root/public/brand/flowatch.config.json"
path="/brand/flowatch.config.json"
mount_target="/usr/share/nginx/html/brand"

tmp="$(mktemp -d)"
containers=()
cleanup() {
  if [ ${#containers[@]} -gt 0 ]; then
    docker rm -f "${containers[@]}" >/dev/null 2>&1 || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
  echo "✗ $1: $2" >&2
  exit 1
}

# nginx runs as uid 101: mktemp's 0700 directory would read as "file missing".
mkdir "$tmp/company" "$tmp/empty"
chmod 755 "$tmp" "$tmp/company" "$tmp/empty"
printf '{ "brand": { "name": "Acme Workflow" } }\n' >"$tmp/company/flowatch.config.json"
chmod 644 "$tmp/company/flowatch.config.json"

# start <case> <docker run options...> — sets $id (not a subshell, so that the
# trap sees the container).
start() {
  local case_name="$1"
  shift
  id="$(docker run -d -p 127.0.0.1::8080 "$@" "$image")" ||
    fail "$case_name" "container did not start"
  containers+=("$id")
}

# wait_ready <case> <container id> — sets $base once / answers.
wait_ready() {
  local port
  port="$(docker port "$2" 8080/tcp | head -n 1)" || fail "$1" "no published port"
  base="http://$port"
  for _ in $(seq 1 40); do
    curl -fs -o /dev/null --max-time 2 "$base/" && return 0
    sleep 0.5
  done
  docker logs "$2" >&2 || true
  fail "$1" "container not ready after 20 s"
}

# get <path> — sets $status; body in $tmp/body, headers in $tmp/headers.
get() {
  status="$(curl -s --max-time 5 -D "$tmp/headers" -o "$tmp/body" -w '%{http_code}' "$base$1")" ||
    fail "$case_name" "request for $1 failed"
}

start "shipped default"
default_id="$id"
start "company mount" -v "$tmp/company:$mount_target:ro"
company_id="$id"
start "mount without the file" -v "$tmp/empty:$mount_target:ro"
empty_id="$id"

case_name="shipped default"
wait_ready "$case_name" "$default_id"
get "$path"
[ "$status" = 200 ] || fail "$case_name" "status $status, expected 200"
cache="$(tr -d '\r' <"$tmp/headers" | sed -n 's/^[Cc]ache-[Cc]ontrol: //p')"
[ "$cache" = "no-cache" ] || fail "$case_name" "Cache-Control '$cache', expected 'no-cache'"
cmp -s "$tmp/body" "$shipped" || fail "$case_name" "body differs from public$path"
for asset in flowatch-mark-light.svg flowatch-mark-dark.svg flowatch-favicon.svg; do
  get "/brand/$asset"
  [ "$status" = 200 ] || fail "$case_name" "$asset: status $status, expected 200"
  type="$(tr -d '\r' <"$tmp/headers" | sed -n 's/^[Cc]ontent-[Tt]ype: //p')"
  [ "$type" = "image/svg+xml" ] || fail "$case_name" "$asset: Content-Type '$type'"
done
echo "✓ $case_name"

case_name="company mount"
wait_ready "$case_name" "$company_id"
get "$path"
[ "$status" = 200 ] || fail "$case_name" "status $status, expected 200"
cmp -s "$tmp/body" "$tmp/company/flowatch.config.json" ||
  fail "$case_name" "mounted content not served"
printf '{ "brand": { "name": "Acme Workflow 2" } }\n' >"$tmp/company/flowatch.config.json"
get "$path"
cmp -s "$tmp/body" "$tmp/company/flowatch.config.json" ||
  fail "$case_name" "edited content not served"
echo "✓ $case_name"

case_name="mount without the file"
wait_ready "$case_name" "$empty_id"
get "$path"
[ "$status" = 404 ] || fail "$case_name" "status $status, expected 404"
get "/"
[ "$status" = 200 ] || fail "$case_name" "/ answered $status, expected 200"
echo "✓ $case_name"
