#!/usr/bin/env bash
# Saves a Redis snapshot from the Compose stack and keeps the newest 7 backups.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP=7
mkdir -p "$BACKUP_DIR"

docker compose exec -T redis redis-cli SAVE > /dev/null
file="$BACKUP_DIR/dump-$(date +%Y%m%d-%H%M%S).rdb"
docker compose cp redis:/data/dump.rdb "$file"
echo "Saved $file"

ls -t "$BACKUP_DIR"/dump-*.rdb | tail -n +$((KEEP + 1)) | while read -r old; do
  rm -- "$old"
  echo "Removed $old"
done