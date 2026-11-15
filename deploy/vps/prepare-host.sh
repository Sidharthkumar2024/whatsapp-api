#!/usr/bin/env bash
# Prepare a dedicated Debian or Ubuntu host before configuring DNS or Compose.
set -euo pipefail
umask 077
export GIT_OPTIONAL_LOCKS=0

release_root=/opt/nexaflow/releases
secret_root=/etc/nexaflow
mode=
commit=
checkout=
bundle=
bundle_checksum=
archive=
archive_checksum=
archive_tar=
scratch=
staging=

usage() {
  cat <<'USAGE'
Usage:
  bash prepare-host.sh [--dry-run | --apply] --commit <full Git SHA> --checkout <clean Git checkout>
  bash prepare-host.sh [--dry-run | --apply] --commit <full Git SHA> --bundle <Git bundle> --bundle-sha256 <SHA-256>
  bash prepare-host.sh [--dry-run | --apply] --commit <full Git SHA> --archive <Git tar archive> --archive-sha256 <SHA-256>
  sudo bash prepare-host.sh --install-docker-only
  bash prepare-host.sh --verify --commit <full Git SHA>

Dry-run checks the release source without requiring Linux or root.
Apply requires a dedicated Ubuntu/Debian systemd host, root and Git.
Use git archive --format=tar.gz --output=release.tar.gz HEAD to transfer
the reviewed commit's files without Git history. Calculate its SHA-256 and
transfer the archive securely. Self-contained Git bundles remain supported.
Secrets belong in /etc/nexaflow, outside the staged Docker build context.
USAGE
}

fail() { printf 'prepare-host: %s\n' "$*" >&2; exit 1; }
cleanup() {
  if [[ -n $staging ]]; then find "$staging" -depth -delete; fi
  if [[ -n $scratch ]]; then find "$scratch" -depth -delete; fi
}
trap cleanup EXIT

while (($#)); do
  case $1 in
    --dry-run|--apply|--verify|--install-docker-only)
      [[ -z $mode ]] || fail "Choose exactly one mode."
      mode=${1#--}
      shift ;;
    --commit|--checkout|--bundle|--bundle-sha256|--archive|--archive-sha256)
      (($# >= 2)) && [[ $2 != --* ]] || fail "Missing value for $1."
      case $1 in
        --commit) commit=$2 ;;
        --checkout) checkout=$2 ;;
        --bundle) bundle=$2 ;;
        --bundle-sha256) bundle_checksum=$2 ;;
        --archive) archive=$2 ;;
        --archive-sha256) archive_checksum=$2 ;;
      esac
      shift 2 ;;
    -h|--help) usage; exit ;;
    *) fail "Unknown option $1. Run with --help." ;;
  esac
done

mode=${mode:-dry-run}
if [[ $mode == install-docker-only ]]; then
  [[ -z $commit && -z $checkout && -z $bundle && -z $bundle_checksum && -z $archive && -z $archive_checksum ]] ||
    fail "Docker-only setup takes no release arguments."
else
  [[ $commit =~ ^[a-f0-9]{40}$ ]] || fail "Provide a full lowercase Git commit SHA."
fi
release_dir=$release_root/$commit
marker=.nexaflow-release-sha
required_files=(.dockerignore package-lock.json apps/api/Dockerfile apps/web/Dockerfile deploy/vps/docker-compose.prod.yml deploy/vps/Caddyfile)
docker_packages=(docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin)
conflicting_packages=(docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc)

require_command() { command -v "$1" >/dev/null || fail "Required command is missing: $1."; }

read_host() {
  [[ ${EUID} -eq 0 ]] || fail "Apply and verify require root."
  [[ $(uname -s) == Linux && -r /etc/os-release && -d /run/systemd/system ]] ||
    fail "A Linux systemd host with /etc/os-release is required."
  # shellcheck source=/dev/null
  . /etc/os-release
  os=${ID:-}
  suite=${VERSION_CODENAME:-}
  if [[ $os == ubuntu ]]; then suite=${UBUNTU_CODENAME:-$suite}; fi
  case "$os:$suite" in
    ubuntu:jammy|ubuntu:noble|ubuntu:resolute|ubuntu:stonking|debian:bookworm|debian:trixie) ;;
    *) fail "Unsupported Docker apt distribution: $os/$suite." ;;
  esac
  arch=$(dpkg --print-architecture)
  case "$arch" in amd64|arm64) ;; *) fail "This deployment supports amd64 and arm64 hosts." ;; esac
}

check_directory() {
  local directory=$1 owner mode_bits
  [[ -d $directory && ! -L $directory ]] || fail "Expected a real directory at $directory."
  read -r owner mode_bits < <(stat -c '%u %a' -- "$directory")
  [[ $owner == 0 ]] && (( (8#$mode_bits & 022) == 0 )) ||
    fail "Expected root ownership and no group or public write access at $directory."
}

ensure_directory() {
  local directory=$1 permissions=$2
  if [[ ! -e $directory && ! -L $directory ]]; then
    install -d -m "$permissions" -- "$directory"
  fi
  check_directory "$directory"
}

verify_release() {
  local file
  check_directory /opt
  check_directory /opt/nexaflow
  check_directory "$release_root"
  check_directory "$release_dir"
  [[ -f $release_dir/$marker && ! -L $release_dir/$marker &&
      $(<"$release_dir/$marker") == "$commit" ]] || fail "Release marker mismatch at $release_dir."
  for file in "${required_files[@]}"; do
    [[ -f $release_dir/$file && ! -L $release_dir/$file ]] || fail "Missing release file: $file."
  done
}

verify_secrets_directory() {
  check_directory "$secret_root"
  [[ $(stat -c %a -- "$secret_root") == 700 ]] || fail "$secret_root must have mode 0700."
}

installed() {
  [[ $(dpkg-query -W -f='${db:Status-Status}' "$1" 2>/dev/null || true) == installed ]]
}

check_docker_conflicts() {
  local package
  for package in "${conflicting_packages[@]}"; do
    if installed "$package"; then
      fail "Conflicting package $package is installed. Review this host before proceeding."
    fi
  done
  if command -v docker >/dev/null && ! installed docker-ce-cli; then
    fail "An unmanaged Docker executable is installed. Review this host before proceeding."
  fi
}

verify_docker() {
  local package
  for package in "${docker_packages[@]}"; do
    installed "$package" || fail "Missing official Docker package: $package."
  done
  systemctl is-active --quiet docker || fail "The local Docker service is inactive."
  env -u DOCKER_HOST -u DOCKER_CONTEXT -u DOCKER_TLS_VERIFY -u DOCKER_CERT_PATH \
    docker --host unix:///var/run/docker.sock version --format 'Docker Engine {{.Server.Version}}'
  docker buildx version
  docker compose version
}

inspect_archive() {
  python3 - "$archive_tar" "$1" "${required_files[@]}" <<'PY'
from pathlib import Path
import shutil
import sys
import tarfile

archive_path, destination, *required = sys.argv[1:]

def fail(message):
    raise ValueError(message)

try:
    with tarfile.open(archive_path, mode="r:") as archive:
        entries = {}
        for entry in archive:
            if entry.type not in (tarfile.REGTYPE, tarfile.AREGTYPE, tarfile.DIRTYPE) or entry.issparse():
                fail(f"non-regular archive member: {entry.name!r}")
            name = entry.name.removesuffix("/") if entry.isdir() else entry.name
            parts = name.split("/")
            if any(part in ("", ".", "..") for part in parts) or "\\" in name or any(ord(c) < 32 or ord(c) == 127 for c in name):
                fail(f"unsafe archive path: {name!r}")
            for index, part in enumerate(parts):
                lowered = part.lower()
                if lowered in (".git", ".nexaflow-release-sha"):
                    fail(f"forbidden archive path: {name!r}")
                if lowered == ".env" or lowered.startswith(".env."):
                    if index != len(parts) - 1 or entry.isdir() or not lowered.endswith(".example"):
                        fail(f"secret dotenv path: {name!r}")
            if name in entries:
                fail(f"duplicate archive path: {name!r}")
            entries[name] = entry

        # A valid Git tar ends with zero blocks. Reject extra hidden members
        # or malformed bytes after the first apparent end-of-archive marker.
        archive.fileobj.seek(archive.offset)
        padding_size = 0
        while block := archive.fileobj.read(1024 * 1024):
            if block.strip(b"\0"):
                fail("unexpected data after the final tar member")
            padding_size += len(block)
        if padding_size < 1024:
            fail("missing end-of-archive padding")

        for name in entries:
            parent = name.rpartition("/")[0]
            while parent:
                if parent in entries and not entries[parent].isdir():
                    fail(f"archive member has a regular file as a parent: {name!r}")
                parent = parent.rpartition("/")[0]
        for name in required:
            if name not in entries or not entries[name].isfile():
                fail(f"missing release file: {name}")

        if destination:
            root = Path(destination)
            for name, entry in entries.items():
                path = root / name
                if entry.isdir():
                    path.mkdir(parents=True, exist_ok=True)
                else:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(entry) as source, path.open("xb") as target:
                        shutil.copyfileobj(source, target, 1024 * 1024)
                    path.chmod(0o700 if entry.mode & 0o111 else 0o600)
except (ValueError, OSError, tarfile.TarError) as error:
    sys.exit(f"prepare-host: invalid Git archive: {error}")
PY
}

verify_archive() {
  local actual_checksum actual_commit
  require_command python3
  [[ -f $archive && ! -L $archive ]] || fail "Use a regular Git archive file."
  scratch=$(mktemp -d)
  python3 - "$archive" "$scratch/input" <<'PY'
import os
import shutil
import stat
import sys

try:
    with os.fdopen(os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError("expected a regular file")
        with open(sys.argv[2], "xb") as destination:
            shutil.copyfileobj(source, destination, 1024 * 1024)
except (ValueError, OSError) as error:
    sys.exit(f"prepare-host: could not read Git archive: {error}")
PY
  if command -v sha256sum >/dev/null; then
    actual_checksum=$(sha256sum < "$scratch/input")
  else
    require_command shasum
    actual_checksum=$(shasum -a 256 < "$scratch/input")
  fi
  [[ ${actual_checksum%% *} == "$archive_checksum" ]] || fail "Git archive SHA-256 mismatch."
  archive_tar=$scratch/release.tar
  if [[ $(od -An -tx1 -N2 "$scratch/input" | tr -d '[:space:]') == 1f8b ]]; then
    require_command gzip
    gzip -dc "$scratch/input" > "$archive_tar" || fail "Could not decompress the Git archive."
  else
    mv -- "$scratch/input" "$archive_tar"
  fi
  actual_commit=$(git get-tar-commit-id < "$archive_tar") || fail "Git archive is missing its commit ID."
  [[ $actual_commit == "$commit" ]] || fail "Git archive commit does not match the selected release."
  inspect_archive ""
}

verify_source() {
  local file
  require_command git
  if [[ -n $archive || -n $archive_checksum ]]; then
    [[ -n $archive && $archive_checksum =~ ^[a-f0-9]{64}$ && -z $checkout && -z $bundle && -z $bundle_checksum ]] ||
      fail "Provide --archive with --archive-sha256 as the only release source."
    verify_archive
    return
  elif [[ -n $checkout && -z $bundle && -z $bundle_checksum ]]; then
    [[ -d $checkout ]] || fail "Checkout directory is missing."
    source_repo=$(cd -- "$checkout" && pwd -P)
    [[ $(git -C "$source_repo" rev-parse --show-toplevel) == "$source_repo" ]] ||
      fail "Use the root of the source checkout."
    [[ $(git -C "$source_repo" rev-parse HEAD) == "$commit" ]] ||
      fail "Checkout HEAD does not match the selected release."
    git -C "$source_repo" diff --quiet HEAD -- || fail "Source checkout has tracked changes."
  elif [[ -n $bundle && -z $checkout && $bundle_checksum =~ ^[a-f0-9]{64}$ ]]; then
    local actual_checksum advertised_ref bundle_path
    [[ -f $bundle && ! -L $bundle ]] || fail "Use a regular Git bundle file."
    bundle_path=$(cd -- "$(dirname -- "$bundle")" && printf '%s/%s' "$(pwd -P)" "$(basename -- "$bundle")")
    if command -v sha256sum >/dev/null; then
      actual_checksum=$(sha256sum < "$bundle_path")
    else
      actual_checksum=$(shasum -a 256 < "$bundle_path")
    fi
    [[ ${actual_checksum%% *} == "$bundle_checksum" ]] || fail "Git bundle SHA-256 mismatch."
    advertised_ref=$(git bundle list-heads "$bundle_path" | awk -v sha="$commit" '$1 == sha && !ref {ref=$2} END {print ref}')
    [[ $advertised_ref == refs/* || $advertised_ref == HEAD ]] || fail "Bundle does not advertise the selected release."
    scratch=$(mktemp -d)
    source_repo=$scratch/source.git
    git init --quiet --bare "$source_repo"
    git -C "$source_repo" bundle verify "$bundle_path" >/dev/null 2>&1 ||
      fail "Use a self-contained Git bundle without prerequisite commits."
    git -C "$source_repo" fetch --quiet --no-tags --no-recurse-submodules "$bundle_path" "$advertised_ref"
    [[ $(git -C "$source_repo" rev-parse 'FETCH_HEAD^{commit}') == "$commit" ]] ||
      fail "Bundle ref does not resolve to the selected commit."
  else
    fail "Provide --checkout, --bundle with --bundle-sha256, or --archive with --archive-sha256."
  fi
  for file in "${required_files[@]}"; do
    git -C "$source_repo" cat-file -e "$commit:$file" || fail "Missing release file: $file."
  done
  git -C "$source_repo" ls-tree -r "$commit" | awk -F '\t' '
    $1 ~ /^(120000|160000) / || $2 == ".nexaflow-release-sha" { invalid=1 }
    $2 ~ /(^|\/)\.env($|\.)/ && $2 !~ /\.example$/ { invalid=1 }
    END { exit invalid }
  ' || fail "The release must omit tracked secret environment files, links and submodules."
}

install_docker() {
  local package ready=yes sources=/etc/apt/sources.list.d/docker.sources
  local keyring=/etc/apt/keyrings/docker.asc apt_url=https://download.docker.com/linux/$os
  for package in "${docker_packages[@]}"; do
    if ! installed "$package"; then ready=no; fi
  done
  if [[ $ready == no ]]; then
    local -a missing=()
    for package in ca-certificates curl; do
      if ! installed "$package"; then missing+=("$package"); fi
    done
    if ((${#missing[@]})); then
      apt-get update -o APT::Update::Error-Mode=any
      apt-get install -y --no-remove --no-install-recommends "${missing[@]}"
    fi
    if [[ -z $scratch ]]; then scratch=$(mktemp -d); fi
    ensure_directory /etc/apt/keyrings 0755
    cat > "$scratch/docker.sources" <<EOF
Types: deb
URIs: $apt_url
Suites: $suite
Components: stable
Architectures: $arch
Signed-By: $keyring
EOF
    local candidate
    for candidate in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
      if [[ $candidate != "$sources" && -f $candidate ]] &&
        grep -Eq '^[[:space:]]*[^#[:space:]].*download\.docker\.com/linux/' "$candidate"; then
        fail "An existing Docker apt source needs review at $candidate."
      fi
    done
    if [[ -e $sources || -L $sources ]]; then
      [[ -f $sources && ! -L $sources ]] && cmp -s "$scratch/docker.sources" "$sources" ||
        fail "An existing Docker apt source differs at $sources."
    fi
    curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
      --connect-timeout 10 --max-time 60 "$apt_url/gpg" --output "$scratch/docker.asc"
    if [[ -e $keyring || -L $keyring ]]; then
      [[ -f $keyring && ! -L $keyring ]] && cmp -s "$scratch/docker.asc" "$keyring" ||
        fail "The existing Docker apt signing key differs. Verify the rotation before continuing."
    else
      install -m 0644 "$scratch/docker.asc" "$keyring"
    fi
    if [[ ! -e $sources ]]; then install -m 0644 "$scratch/docker.sources" "$sources"; fi
    apt-get update -o APT::Update::Error-Mode=any
    apt-get install -y --no-remove --no-install-recommends "${docker_packages[@]}"
  fi
  systemctl enable --now docker
  verify_docker
}

if [[ $mode == verify ]]; then
  [[ -z $checkout && -z $bundle && -z $bundle_checksum && -z $archive && -z $archive_checksum ]] ||
    fail "Verify uses the already staged release."
  read_host
  verify_release
  verify_secrets_directory
  verify_docker
  printf 'Verified local Docker and staged release %s.\n' "$release_dir"
  if command -v ss >/dev/null; then
    printf 'Current TCP listeners on ports 80 and 443:\n'
    ss -H -ltn '( sport = :80 or sport = :443 )'
    printf 'Current UDP listeners on port 443:\n'
    ss -H -lun 'sport = :443'
  fi
  exit
fi

if [[ $mode == apply || $mode == install-docker-only ]]; then
  read_host
  require_command flock
fi
if [[ $mode != install-docker-only ]]; then verify_source; fi
if [[ $mode == dry-run ]]; then
  printf 'Release %s verified. Apply would install official Docker apt packages if needed and stage source at %s.\n' "$commit" "$release_dir"
  printf 'Host secrets directory: %s. Configure DNS and Compose separately after host verification.\n' "$secret_root"
  exit
fi

check_directory /run
lock=/run/nexaflow-prepare-host.lock
if [[ -e $lock || -L $lock ]]; then
  [[ -f $lock && ! -L $lock ]] || fail "Host preparation lock must be a regular file."
fi
exec 9>"$lock"
flock -n 9 || fail "Another host preparation is running."
check_docker_conflicts
if [[ $mode == install-docker-only ]]; then
  install_docker
  printf 'Official Docker Engine and Compose verified.\n'
  exit
fi
check_directory /opt
ensure_directory /opt/nexaflow 0755
ensure_directory "$release_root" 0755
ensure_directory "$secret_root" 0700
verify_secrets_directory

if [[ -e $release_dir || -L $release_dir ]]; then
  verify_release
else
  staging=$(mktemp -d "$release_root/.stage.XXXXXXXX")
  if [[ -n $archive_tar ]]; then
    inspect_archive "$staging"
  else
    git -C "$source_repo" archive --format=tar "$commit" |
      tar --extract --directory "$staging" --no-same-owner --no-same-permissions
  fi
  printf '%s\n' "$commit" > "$staging/$marker"
  mv -T -- "$staging" "$release_dir"
  staging=
  verify_release
fi

install_docker
printf 'Host prepared. Release: %s\nHost secrets: %s\n' "$release_dir" "$secret_root"
