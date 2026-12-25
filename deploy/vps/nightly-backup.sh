#!/bin/sh
# Copies the live database to this server every night and keeps the last seven.
# It protects against a mistake or a bad release, not against losing the server.
set -eu
umask 077
dir=${NEXAFLOW_BACKUP_DIR:-/var/backups/nexaflow}
db=${NEXAFLOW_DB_CONTAINER:-nexaflow-postgres-1}
mkdir -p "$dir"
file="$dir/nightly-$(date -u +%Y%m%d-%H%M).dump"
trap 'rm -f "$file.part"' EXIT
docker exec "$db" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$file.part"
# A copy that cannot be read back must not replace an older good one.
tables=$(docker exec -i "$db" pg_restore -l < "$file.part" | grep -c 'TABLE DATA')
[ "$tables" -gt 0 ]
mv "$file.part" "$file"
ls -1 "$dir"/nightly-*.dump | sort | head -n -7 | xargs -r rm -f --
echo "Saved $file with $tables tables"
