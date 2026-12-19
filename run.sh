#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
exec 9>.run.lock
flock -n 9 || { echo "Another run.sh is already running." >&2; exit 1; }
command -v docker >/dev/null || { echo 'Docker is required.' >&2; exit 1; }
python3 scripts/init-env.py
docker compose config --quiet
docker compose up --build --detach --wait --wait-timeout 180
frontend_port=$(sed -n 's/^FRONTEND_PORT=//p' .env)
api_port=$(sed -n 's/^API_PORT=//p' .env)
printf '\nApplication: http://localhost:%s\nAPI health:  http://127.0.0.1:%s/api/health\n' "${frontend_port:-3100}" "${api_port:-8100}"
docker compose ps
