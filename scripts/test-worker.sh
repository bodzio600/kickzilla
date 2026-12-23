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
