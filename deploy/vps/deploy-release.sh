#!/usr/bin/env bash
set -euo pipefail
umask 077

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source_dir=$(cd -- "$script_dir/../.." && pwd -P)

fail() { printf '%s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage:
  deploy-release.sh init-env ABS_ENV_FILE WEB_HOST API_HOST [no-www|legacy-www|nexadly|nextedly]
  deploy-release.sh check|deploy|verify ABS_ENV_FILE [COMPOSE_PROJECT]

Run from a reviewed release on a dedicated Linux VPS. The environment file
must live outside the release directory. Deploy prompts for the first owner
only when the database has no Super Admin. TLS verification requires DNS.
EOF
}

require_external_env() {
  local path=$1 parent
  [[ "$path" = /* ]] || fail 'Use an absolute path for the environment file.'
  parent=$(cd -- "$(dirname -- "$path")" && pwd -P) || fail 'Create the private environment directory first.'
  env_file="$parent/$(basename -- "$path")"
  [[ ! -L "$env_file" ]] || fail 'Use a regular environment file.'
  case "$env_file" in
    "$source_dir"/*) fail 'Keep the environment file outside the release directory.' ;;
  esac
}

validate_hosts() {
  local label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
  local domain="^(${label}\.)+${label}$"
  [[ ${#web_host} -le 253 && "$web_host" =~ $domain ]] || fail 'The web hostname must be a lowercase DNS name.'
  [[ ${#api_host} -le 253 && "$api_host" =~ $domain ]] || fail 'The API hostname must be a lowercase DNS name.'
  [[ "$web_host" != "$api_host" ]] || fail 'Use separate web and API hostnames.'
  split_domain=
  case "$site_profile" in
    nexadly.caddy|nextedly.caddy)
      split_domain="${site_profile%.caddy}.com"
      [[ "$web_host" = "whatsapp.$split_domain" && "$api_host" = "api.$split_domain" && "$split_origins" = true ]] ||
        fail "The split profile requires whatsapp.$split_domain, api.$split_domain, and split origins enabled." ;;
    no-www.caddy|legacy-www.caddy)
      [[ "$split_origins" = false ]] || fail 'Split origins require a branded split profile.'
      [[ ! "$web_host" =~ ^(whatsapp|login|signup|inbox)\.(nexadly|nextedly)\.com$ ]] ||
        fail 'Use the corresponding branded split profile for this web hostname.' ;;
    *) fail 'Unknown Caddy site profile.' ;;
  esac
  [[ "$site_profile" != legacy-www.caddy || "$api_host" != "www.$web_host" ]] ||
    fail 'The legacy www alias conflicts with the API hostname.'
}

operation=${1:-}
if [[ "$operation" = -h || "$operation" = --help ]]; then usage; exit 0; fi

if [[ "$operation" = init-env ]]; then
  [[ $# = 4 || $# = 5 ]] || { usage >&2; exit 2; }
  require_external_env "$2"
  web_host=$3 api_host=$4 site_profile="${5:-no-www}.caddy" split_origins=false
  case "$site_profile" in nexadly.caddy|nextedly.caddy) split_origins=true ;; esac
  validate_hosts
  [[ ! -e "$env_file" ]] || fail 'The environment file already exists.'
  postgres_secret=$(openssl rand -hex 32)
  jwt_secret=$(openssl rand -base64 48)
  encryption_key=$(openssl rand -base64 32)
  webhook_token=$(openssl rand -hex 32)
  (
    set -o noclobber
    cat > "$env_file" <<EOF
DOMAIN_WEB=$web_host
DOMAIN_API=$api_host
WEB_URL=https://$web_host
NEXTEDLY_SPLIT_ORIGINS=$split_origins
CADDY_SPLIT_SITES=$site_profile
POSTGRES_PASSWORD=$postgres_secret
JWT_SECRET=$jwt_secret
TENANT_TOKEN_ENCRYPTION_KEY=$encryption_key
WHATSAPP_WEBHOOK_TOKEN=$webhook_token
EMAIL_STRICT_DELIVERY=true
EOF
  )
  printf 'Created private environment file at %s.\n' "$env_file"
  exit 0
fi

case "$operation" in check|deploy|verify) ;; *) usage >&2; exit 2 ;; esac
[[ $# = 2 || $# = 3 ]] || { usage >&2; exit 2; }
require_external_env "$2"
[[ -f "$env_file" && -r "$env_file" ]] || fail 'The private environment file is missing.'
file_mode=$(stat -c '%a' "$env_file" 2>/dev/null || stat -f '%Lp' "$env_file")
[[ "$file_mode" = 600 ]] || fail 'Set the environment file permissions to 0600.'
project=${3:-nexaflow}
[[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || fail 'Use a valid Compose project name.'

compose=(docker compose --project-name "$project" --env-file "$env_file" -f "$script_dir/docker-compose.prod.yml")
"${compose[@]}" config --quiet
effective_environment=$("${compose[@]}" config --environment)
env_value() { awk -v key="$1" 'index($0, key "=") == 1 { print substr($0, length(key) + 2); exit }' <<< "$effective_environment"; }
for policy_flag in YOUTUBE_COMMENT_REPLIES_ENABLED YOUTUBE_LIVE_CHAT_ENABLED CAMPAIGN_RECURRENCE_ENABLED META_NATIVE_GIF_ENABLED; do
  policy_value=$(env_value "$policy_flag")
  case "${policy_value:-false}" in true|false) ;; *) fail "$policy_flag must be exactly true or false." ;; esac
done
for provider in YOUTUBE LINKEDIN; do
  client_id=$(env_value "${provider}_OAUTH_CLIENT_ID")
  client_secret=$(env_value "${provider}_OAUTH_CLIENT_SECRET")
  [[ -z "$client_id" && -z "$client_secret" || -n "$client_id" && -n "$client_secret" ]] ||
    fail "$provider OAuth requires both client settings; configure the pair without exposing its values."
done
if [[ $(env_value YOUTUBE_COMMENT_REPLIES_ENABLED) = true || $(env_value YOUTUBE_LIVE_CHAT_ENABLED) = true ]]; then
  [[ -n $(env_value YOUTUBE_OAUTH_CLIENT_ID) && -n $(env_value YOUTUBE_OAUTH_CLIENT_SECRET) ]] ||
    fail 'Enabled YouTube replies require the server OAuth client pair. Channel consent and live acceptance remain separate.'
fi
web_host=$(env_value DOMAIN_WEB)
api_host=$(env_value DOMAIN_API)
site_profile=$(env_value CADDY_SPLIT_SITES)
split_origins=$(env_value NEXTEDLY_SPLIT_ORIGINS)
site_profile=${site_profile:-legacy-www.caddy}
split_origins=${split_origins:-false}
validate_hosts
web_origin=$(env_value WEB_URL)
[[ -z "$web_origin" || "$web_origin" = "https://$web_host" ]] || fail 'WEB_URL must match the HTTPS web hostname.'
postgres_secret=$(env_value POSTGRES_PASSWORD)
jwt_secret=$(env_value JWT_SECRET)
encryption_key=$(env_value TENANT_TOKEN_ENCRYPTION_KEY)
[[ "$postgres_secret" =~ ^[A-Za-z0-9_-]{32,}$ ]] || fail 'Use a URL-safe PostgreSQL password of at least 32 characters.'
[[ ${#jwt_secret} -ge 32 && "$jwt_secret" != replace-me* ]] || fail 'Generate a distinct JWT signing secret.'
[[ "$encryption_key" =~ ^[A-Za-z0-9+/]{43}=$ ]] || fail 'Use a base64-encoded 32-byte tenant encryption key.'
unset effective_environment postgres_secret jwt_secret encryption_key web_origin

probe_https() {
  local url=$1 status
  status=$(curl --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 --max-time 12 \
    --output /dev/null --write-out '%{http_code}' --proto '=https' "$url")
  [[ "$status" = 200 ]] || fail "Expected HTTP 200 from $url, got $status."
  printf 'HTTPS 200 %s\n' "$url"
}

verify_https() {
  probe_https "https://$web_host/"
  probe_https "https://$api_host/api/v1/ready"
  probe_https "https://$api_host/api/v1/pricing/plans"
  if [[ -n "$split_domain" ]]; then
    probe_https "https://login.$split_domain/login"
    probe_https "https://signup.$split_domain/signup"
    probe_https "https://inbox.$split_domain/inbox"
    if [[ "$split_domain" = "nexadly.com" ]]; then
      probe_https "https://partner.$split_domain/partner/dashboard"
    fi
  else
    probe_https "https://$web_host/login"
  fi
}

if [[ "$operation" = check ]]; then
  printf 'Compose configuration valid for %s and %s.\n' "$web_host" "$api_host"
  exit 0
fi
if [[ "$operation" = verify ]]; then verify_https; exit 0; fi

[[ "$(uname -s)" = Linux ]] || fail 'Deploy from the Linux VPS.'
if [[ -n ${DOCKER_CONTEXT:-} ]]; then
  docker_endpoint=$(docker context inspect "$DOCKER_CONTEXT" --format '{{ (index .Endpoints "docker").Host }}')
elif [[ -n ${DOCKER_HOST:-} ]]; then
  docker_endpoint=$DOCKER_HOST
else
  docker_endpoint=$(docker context inspect --format '{{ (index .Endpoints "docker").Host }}')
fi
[[ "$docker_endpoint" = unix://* ]] || fail 'Select the local VPS Docker socket before deploying.'
docker info --format '{{ .ServerVersion }}' > /dev/null
exec 9>"$env_file.$project.deploy.lock"
flock -n 9 || fail 'Another deployment is running for this project and environment file.'

"${compose[@]}" run --rm --no-deps -T --entrypoint caddy caddy \
  validate --config /etc/caddy/Caddyfile --adapter caddyfile
"${compose[@]}" build api
"${compose[@]}" run --rm --no-deps -T --entrypoint sh api -ec 'test -w /tmp/nexaflow-media'
"${compose[@]}" build web
"${compose[@]}" up -d --wait --wait-timeout 120 postgres redis

backup_dir="$env_file.$project.backups"
[[ ! -L "$backup_dir" ]] || fail 'Use a regular private backup directory.'
mkdir -m 700 -p -- "$backup_dir"
backup_path=$(mktemp "$backup_dir/postgres-$(date -u +%Y%m%dT%H%M%SZ).XXXXXX")
"${compose[@]}" exec -T postgres sh -eu -c \
  'PGPASSWORD="$POSTGRES_PASSWORD" exec pg_dump -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup_path"
"${compose[@]}" exec -T postgres pg_restore --list < "$backup_path" > /dev/null
printf 'PostgreSQL backup verified: %s\n' "$backup_path"

query_postgres() {
  "${compose[@]}" exec -T postgres sh -eu -c \
    'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -qtAc "$1"' sh "$1"
}
user_tables=$(query_postgres "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'")
if [[ "$user_tables" != 0 ]]; then
  baseline=$(query_postgres "SELECT EXISTS (SELECT 1 FROM public._prisma_migrations WHERE migration_name = '20261109000000_initial_schema' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)" 2>/dev/null) || baseline=f
  [[ "$baseline" = t ]] || fail 'This database needs an explicit migration baseline before deployment.'
fi

"${compose[@]}" run --rm --no-deps -T api sh -eu -s < "$script_dir/migrate-production.sh"

initialize=("${compose[@]}" run --rm --no-deps -T api node --import tsx apps/api/src/scripts/initialize-production.ts)
if "${initialize[@]}" --ensure; then
  :
else
  result=$?
  [[ "$result" = 3 ]] || exit "$result"
  [[ -t 0 ]] || fail 'The first deployment needs an interactive terminal to create the owner.'
  IFS= read -r -p 'Production owner email: ' owner_email
  IFS= read -rs -p 'Production owner password (at least 16 characters): ' owner_password
  printf '\n'
  IFS= read -rs -p 'Confirm production owner password: ' owner_confirmation
  printf '\n'
  [[ "$owner_password" = "$owner_confirmation" ]] || fail 'The passwords did not match.'
  printf '%s\n%s\n' "$owner_email" "$owner_password" | "${initialize[@]}" --create-owner
  unset owner_email owner_password owner_confirmation
fi

previous_api=$("${compose[@]}" ps --all --quiet api)
if [[ -n "$previous_api" ]]; then
  media_mount=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/tmp/nexaflow-media"}}{{.Type}}{{end}}{{end}}' "$previous_api")
  if [[ -z "$media_mount" ]]; then
    [[ "$(docker inspect --format '{{.State.Running}}' "$previous_api")" = true ]] || fail 'Inspect the stopped API for legacy WhatsApp media before replacing it. See the VPS media migration guide.'
    legacy_media=$(docker exec "$previous_api" sh -eu -c 'if [ -d /tmp/nexaflow-media ]; then find /tmp/nexaflow-media -type f -print -quit; fi')
    [[ -z "$legacy_media" ]] || fail 'The previous API has WhatsApp files on its container disk. Follow the VPS media migration guide before replacing it.'
  fi
fi

"${compose[@]}" up -d --no-build --wait --wait-timeout 180 api web worker caddy
verify_https

# Free disk space only after the new release is healthy. This removes week-old
# build cache and untagged images. It never touches volumes, customer media,
# database backups, containers or release folders, and never fails a deploy.
docker builder prune --all --force --filter until=168h > /dev/null || printf 'Build cache cleanup skipped.\n' >&2
docker image prune --force --filter until=168h > /dev/null || printf 'Old image cleanup skipped.\n' >&2
