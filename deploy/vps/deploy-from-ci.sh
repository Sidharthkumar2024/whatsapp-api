#!/usr/bin/env bash
set -euo pipefail
umask 077

source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
cd "$source_dir"

fail() { printf '%s\n' "$*" >&2; exit 1; }

host=${VPS_HOST:-129.121.171.118}
port=${VPS_SSH_PORT:-22}
[[ "$host" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] || fail 'VPS_HOST must be an IPv4 address or DNS hostname.'
[[ "$port" =~ ^[0-9]{1,5}$ ]] && (( 10#$port > 0 && 10#$port <= 65535 )) || fail 'VPS_SSH_PORT must be between 1 and 65535.'
[[ -n ${VPS_SSH_PRIVATE_KEY:-} ]] || fail 'Configure the production VPS_SSH_PRIVATE_KEY secret.'
[[ -n ${VPS_SSH_KNOWN_HOSTS:-} ]] || fail 'Configure the trusted production VPS_SSH_KNOWN_HOSTS secret.'

commit=${RELEASE_COMMIT:-${GITHUB_SHA:-}}
[[ "$commit" =~ ^[a-f0-9]{40}$ ]] || fail 'RELEASE_COMMIT must contain the full verified Git commit.'
[[ "$(git rev-parse --verify "$commit^{commit}")" == "$commit" ]] || fail 'The release commit is unavailable in this checkout.'

scratch=$(mktemp -d)
cleanup() {
  if [[ -d "$scratch" ]]; then find "$scratch" -depth -delete; fi
}
trap cleanup EXIT
printf '%s\n' "$VPS_SSH_PRIVATE_KEY" > "$scratch/key"
printf '%s\n' "$VPS_SSH_KNOWN_HOSTS" > "$scratch/known_hosts"
unset VPS_SSH_PRIVATE_KEY VPS_SSH_KNOWN_HOSTS
chmod 600 "$scratch/key" "$scratch/known_hosts"
ssh-keygen -y -f "$scratch/key" </dev/null >/dev/null || fail 'The deployment key must be a usable, non-interactive SSH private key.'

known_host=$host
if [[ "$port" != 22 ]]; then known_host="[$host]:$port"; fi
ssh-keygen -F "$known_host" -f "$scratch/known_hosts" >/dev/null || fail 'The trusted host key file has no entry for the configured VPS and SSH port.'
options=(
  -o BatchMode=yes -o StrictHostKeyChecking=yes
  -o "UserKnownHostsFile=$scratch/known_hosts" -o IdentitiesOnly=yes
  -o IPQoS=none
  -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=4
  -i "$scratch/key"
)

ssh "${options[@]}" -p "$port" "root@$host" \
  'test "$(id -u)" = 0 && test -r /etc/nexaflow/production.env' ||
  fail 'The VPS must have root SSH access and its existing private /etc/nexaflow/production.env configuration.'

git archive --format=tar.gz --output="$scratch/release.tar.gz" "$commit"
git show "$commit:deploy/vps/prepare-host.sh" > "$scratch/prepare-host.sh"
checksum=$(sha256sum "$scratch/release.tar.gz" | cut -d ' ' -f 1)
remote_dir=$(ssh "${options[@]}" -p "$port" "root@$host" \
  'umask 077; install -d -m 700 /root/nexaflow-transfer; mktemp -d /root/nexaflow-transfer/github.XXXXXXXX')
[[ "$remote_dir" =~ ^/root/nexaflow-transfer/github\.[A-Za-z0-9]+$ ]] || fail 'The VPS returned an invalid staging directory.'

scp -q "${options[@]}" -P "$port" "$scratch/release.tar.gz" "$scratch/prepare-host.sh" "root@$host:$remote_dir/"
ssh "${options[@]}" -p "$port" "root@$host" bash -se -- "$remote_dir" "$commit" "$checksum" <<'REMOTE'
set -euo pipefail
stage=$1
commit=$2
checksum=$3
bash "$stage/prepare-host.sh" --apply --commit "$commit" \
  --archive "$stage/release.tar.gz" --archive-sha256 "$checksum" </dev/null
cd "/opt/nexaflow/releases/$commit"
bash deploy/vps/deploy-release.sh deploy /etc/nexaflow/production.env </dev/null
printf 'Deployed and verified Nexa Flow commit %s.\n' "$commit"
REMOTE
