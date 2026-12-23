#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
compose=(docker compose --env-file .env -p kickzilla-test -f tests/compose.yml)
trap '"${compose[@]}" down --remove-orphans' EXIT
"${compose[@]}" up --detach --wait --wait-timeout 90
"${compose[@]}" exec -T backend node < tests/email.cjs &
email=$!
"${compose[@]}" exec -T backend node < tests/worker.cjs
wait "$email"
retention() { "${compose[@]}" exec -T db psql -qU kickzilla_test -d kickzilla_test -v seed="$1" < tests/retention.sql; }
retention 1
"${compose[@]}" restart worker
"${compose[@]}" up --detach --wait --wait-timeout 90 worker
retention 0
