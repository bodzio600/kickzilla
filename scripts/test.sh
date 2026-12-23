#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
bash tests/nginx.sh
docker compose exec -T backend node < tests/api.cjs
