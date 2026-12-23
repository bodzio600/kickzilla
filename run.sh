#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
exec 9>.run.lock
flock -n 9 || { echo "Another run.sh is already running." >&2; exit 1; }
command -v docker >/dev/null || { echo 'Docker is required.' >&2; exit 1; }
case "${1:-}" in
  "") force_worker=false ;;
  --restart-worker) force_worker=true ;;
  *) echo "Usage: ./run.sh [--restart-worker]" >&2; exit 2 ;;
esac
python3 scripts/init-env.py
docker compose config --quiet
up=(docker compose up --detach --wait --wait-timeout 180)
"${up[@]}" --build backend frontend

# Track Docker build inputs by content, including uncommitted changes and deletions.
# Proxy lists are mounted at runtime and must never trigger a rebuild.
worker_hash=$(
  cd worker
  find src Cargo.toml Cargo.lock Dockerfile .dockerignore -type f -print0 |
    LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1
)
worker_id=$(docker compose ps --all --quiet worker)
state=.run.worker
image_content() {
  docker image inspect --format '{{json .RootFS.Layers}} {{json .Config}}' "$1"
}

# Compose may publish a new manifest even when the runnable image is identical.
# Read the old image before rebuilding, while its tag is still available.
replace=$force_worker
if [[ -z "$worker_id" || "$force_worker" == true ]]; then
  docker compose build worker
  replace=true
elif [[ ! -f "$state" || "$(<"$state")" != "$worker_hash $worker_id" ]]; then
  current_image=$(docker inspect --format '{{.Image}}' "$worker_id")
  before=$(image_content "$current_image")
  docker compose build worker
  image_name=$(docker compose config --format json | python3 -c 'import json,sys; print(json.load(sys.stdin)["services"]["worker"]["image"])')
  after=$(image_content "$image_name")
  if [[ "$before" != "$after" ]]; then replace=true; fi
fi

if [[ "$replace" == true ]]; then
  "${up[@]}" --no-deps --no-build --force-recreate worker
  worker_id=$(docker compose ps --quiet worker)
else
  echo "Worker unchanged. Preserving existing container."
  "${up[@]}" --no-deps --no-build --no-recreate worker
fi
printf '%s %s\n' "$worker_hash" "$worker_id" > "$state"
frontend_port=$(sed -n 's/^FRONTEND_PORT=//p' .env)
api_port=$(sed -n 's/^API_PORT=//p' .env)
printf '\nApplication: http://localhost:%s\nAPI health:  http://127.0.0.1:%s/api/health\n' "${frontend_port:-3100}" "${api_port:-8100}"
docker compose ps
