#!/bin/sh
set -eu

# Inside the API image, use an isolated Prisma schema directory so the
# production baseline and the legacy reference history are never mixed.
prisma_dir=/app/packages/db/prisma
work_dir=$(mktemp -d)
trap 'rm -f "$work_dir/schema.prisma" "$work_dir/migrations"; rmdir "$work_dir"' EXIT
cp "$prisma_dir/schema.prisma" "$work_dir/schema.prisma"
ln -s "$prisma_dir/production-migrations" "$work_dir/migrations"

node /app/node_modules/prisma/build/index.js migrate deploy --schema "$work_dir/schema.prisma"
node /app/node_modules/prisma/build/index.js migrate diff \
  --from-schema-datasource "$work_dir/schema.prisma" \
  --to-schema-datamodel "$work_dir/schema.prisma" --exit-code
