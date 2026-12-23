#!/bin/bash
set -euo pipefail
here=$(pwd)
target=$(cat release)
export COMPOSE_PARALLEL_LIMIT=1
exec docker compose -p nexaflow --env-file /etc/nexaflow/production.env -f "$target/deploy/vps/docker-compose.prod.yml" -f "$here/run.json" "$@"
