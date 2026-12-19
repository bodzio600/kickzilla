#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
mkdir -p backup
stamp=$(date -u +%Y%m%dT%H%M%SZ)
folder=$(mktemp -d "backup/${stamp}-XXXXXX")
trap 'echo "Backup failed. Partial files: $folder" >&2' ERR
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$folder/database.dump"
tar -czf "$folder/config-and-source.tar.gz" --exclude='./.git' --exclude='./backup' --exclude='./artifacts' --exclude='node_modules' --exclude='dist' --exclude='target' .
(cd "$folder" && sha256sum database.dump config-and-source.tar.gz > SHA256SUMS)
printf 'Backup created: %s\nContains credentials; store it privately.\n' "$folder"
