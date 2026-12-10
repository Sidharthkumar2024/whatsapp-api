#!/usr/bin/env python3
"""Root-console-only YouTube environment installer; credentials are read from stdin."""
import datetime
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shlex
import stat
import subprocess
import sys
import tempfile
import termios
import time

BASE = "76891c3cf2359679c8bb612d543284f7507f9c25"
TARGET_IP = "129.121.186.160"
RELEASE = Path("/opt/nexaflow/releases") / BASE
CURRENT = Path("/opt/nexaflow/current")
ENV_FILE = Path("/etc/nexaflow/production.env")
BACKUP = Path("/root/nexaflow-migration/youtube-config-20261210")
YOUTUBE_RECEIPT = Path("/root/nexaflow-migration/youtube-oauth-20261210/result.json")
YOUTUBE_SHA = "0c0febfa48ea71b7726948500b687ede2c61e747093d990eb0bd379f436a1ea4"
META_SHA = "58b04c323f74928ec2b987409e731d3697ec783c92cfe97ae16d976e3f834465"
POLICY_SHA = "6742217bd81d3af40c5a7272bca7c8636255a2c8b70973d63d91d108e6a85ca4"
APK_PATH = "apps/web/src/lib/portalLinks.ts"
APK_SHA = "2c717ce02135cbf9c7cf11b38510c06ab171b8f4f85e2621bc173be5724b8ab7"
MANIFEST = ".nexaflow-reviewed-source.json"
SOURCE_GUARDS = {
    "deploy/vps/docker-compose.prod.yml": "8b9744a73de627b7bddaa0407e150b092002cf94694449646879cd5126c4621b",
    "apps/api/docker-entrypoint.sh": "b8f8e7d75641ddff989644530c44b3ebb06c1cf955da2d53387124a91bd51535",
}
SERVICES = ("api", "worker")
CONTAINERS = {"api": "nexaflow-api-1", "worker": "nexaflow-worker-1", "web": "nexaflow-web-1"}
PINS = {service: "nexaflow-" + service + ":before-youtube-config" for service in SERVICES}
KEYS = ("YOUTUBE_OAUTH_CLIENT_ID", "YOUTUBE_OAUTH_CLIENT_SECRET", "YOUTUBE_COMMENT_REPLIES_ENABLED", "YOUTUBE_LIVE_CHAT_ENABLED")
KEY_LINE = re.compile(r"^\s*(?:export\s+)?(" + "|".join(KEYS) + r")\s*=(.*)$")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe_file(path, required=True):
    if any(item.is_symlink() for item in (path, *path.parents)):
        raise RuntimeError("Symlink refused for protected path")
    if required and not path.is_file():
        raise RuntimeError("Protected regular file missing")
    if path.exists() and not path.is_file():
        raise RuntimeError("Protected path is not a regular file")
    return path


def atomic_write(path, data):
    fd, name = tempfile.mkstemp(prefix=".youtube-config-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(name, 0o600)
        os.chown(name, 0, 0)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def command(argv, input_text=None, allow_missing=False):
    # Child output is captured. Never echo provider credentials or arbitrary errors.
    result = subprocess.run(argv, cwd=RELEASE, text=True, input=input_text, capture_output=True, timeout=120)
    if result.returncode:
        if allow_missing and result.returncode == 1:
            return None
        raise RuntimeError("Server command failed with exit status " + str(result.returncode))
    return result.stdout.strip()


def identity(service, allow_missing=False):
    template = "{{.Id}} {{.Image}} {{.State.Status}} {{.State.StartedAt}}"
    value = command(["docker", "inspect", CONTAINERS[service], "--format", template], allow_missing=allow_missing)
    if value is None:
        return None
    parts = value.split()
    if len(parts) != 4 or not re.fullmatch(r"[0-9a-f]{64}", parts[0]) or not re.fullmatch(r"sha256:[0-9a-f]{64}", parts[1]):
        raise RuntimeError("Invalid container identity")
    return {"id": parts[0], "image": parts[1], "status": parts[2], "startedAt": parts[3]}


def only_one_worker(allow_missing=False):
    names = command(["docker", "ps", "-a", "--filter", "label=com.docker.compose.project=nexaflow", "--filter", "label=com.docker.compose.service=worker", "--format", "{{.Names}}"])
    if names.splitlines() != [CONTAINERS["worker"]] and not (allow_missing and not names):
        raise RuntimeError("Expected exactly one existing Compose worker; no workers changed")


def baseline():
    if CURRENT.resolve(strict=True) != RELEASE or not RELEASE.is_dir():
        raise RuntimeError("Current release changed")
    safe_file(ENV_FILE)
    if ENV_FILE.stat().st_uid != 0:
        raise RuntimeError("Production environment file must be root-owned")
    for name, expected in SOURCE_GUARDS.items():
        if digest(safe_file(RELEASE / name).read_bytes()) != expected:
            raise RuntimeError("Compose or entrypoint source changed")
    if digest(safe_file(RELEASE / APK_PATH).read_bytes()) != APK_SHA:
        raise RuntimeError("APK source changed")
    raw = safe_file(RELEASE / MANIFEST).read_bytes()
    manifest = json.loads(raw)
    for key, expected in (("metaPublicPoliciesPatch", POLICY_SHA), ("metaSocialConnectPatch", META_SHA), ("youTubeOAuthHandoffPatch", YOUTUBE_SHA)):
        if manifest.get(key, {}).get("payloadSha256") != expected:
            raise RuntimeError("Required reviewed source metadata missing")
    receipt = json.loads(safe_file(YOUTUBE_RECEIPT).read_bytes())
    if receipt.get("status") != "deployed" or receipt.get("payloadSha256") != YOUTUBE_SHA:
        raise RuntimeError("YouTube source deployment is not verified complete")
    states = {service: identity(service) for service in ("api", "worker", "web")}
    if any(row["status"] != "running" for row in states.values()):
        raise RuntimeError("API, worker and web must already be running")
    if {service: states[service]["image"] for service in ("api", "web")} != receipt.get("images"):
        raise RuntimeError("Live API/web differ from completed YouTube deployment")
    only_one_worker()
    return {"manifestSha256": digest(raw), "web": states["web"], "images": {service: states[service]["image"] for service in SERVICES}}


def verify_untouched(saved, allow_missing_worker=False):
    if CURRENT.resolve(strict=True) != RELEASE or digest(safe_file(RELEASE / MANIFEST).read_bytes()) != saved["manifestSha256"]:
        raise RuntimeError("Release/source metadata changed concurrently")
    if digest(safe_file(RELEASE / APK_PATH).read_bytes()) != APK_SHA or identity("web") != saved["web"]:
        raise RuntimeError("APK or web changed concurrently")
    for name, expected in SOURCE_GUARDS.items():
        if digest(safe_file(RELEASE / name).read_bytes()) != expected:
            raise RuntimeError("Compose or entrypoint changed concurrently")
    only_one_worker(allow_missing=allow_missing_worker)


def parse_env(raw):
    try:
        lines = raw.decode("utf-8").splitlines(keepends=True)
    except UnicodeError:
        raise RuntimeError("Environment file must be UTF-8") from None
    values = {}
    indexes = {}
    for index, line in enumerate(lines):
        match = KEY_LINE.match(line.rstrip("\r\n"))
        if not match:
            continue
        key, text = match.groups()
        if key in values:
            raise RuntimeError("Duplicate YouTube environment key")
        try:
            parts = shlex.split(text, comments=True, posix=True)
        except ValueError:
            raise RuntimeError("Malformed YouTube environment value") from None
        if len(parts) > 1:
            raise RuntimeError("Unexpected YouTube environment value format")
        values[key] = parts[0] if parts else ""
        indexes[key] = index
    return lines, values, indexes


def validate_credentials(value):
    if not isinstance(value, dict) or set(value) != {"clientId", "clientSecret"}:
        raise RuntimeError("Expected JSON with exactly clientId and clientSecret")
    if not isinstance(value["clientId"], str) or not re.fullmatch(r"[A-Za-z0-9-]{8,450}\.apps\.googleusercontent\.com", value["clientId"]):
        raise RuntimeError("Invalid Google OAuth client ID format")
    if not isinstance(value["clientSecret"], str) or not re.fullmatch(r"[A-Za-z0-9_-]{12,500}", value["clientSecret"]):
        raise RuntimeError("Invalid Google OAuth client secret format")
    return value


def read_credentials():
    previous = None
    terminal = sys.stdin.isatty()
    try:
        if terminal:
            previous = termios.tcgetattr(sys.stdin.fileno())
            hidden = previous.copy()
            hidden[3] &= ~(termios.ECHO | termios.ECHONL)
            termios.tcsetattr(sys.stdin.fileno(), termios.TCSANOW, hidden)
        print("AWAITING_YOUTUBE_CREDENTIALS_JSON_STDIN (input hidden)", flush=True)
        line = sys.stdin.readline(8193)
    finally:
        if previous is not None:
            termios.tcsetattr(sys.stdin.fileno(), termios.TCSANOW, previous)
            print(flush=True)
    if not line or len(line) > 8192:
        raise RuntimeError("Missing or oversized credential JSON")
    try:
        value = json.loads(line)
    except (ValueError, UnicodeError):
        raise RuntimeError("Invalid credential JSON") from None
    return validate_credentials(value)


def desired_env(raw, credentials):
    lines, values, indexes = parse_env(raw)
    existing = (values.get(KEYS[0], ""), values.get(KEYS[1], ""))
    requested = (credentials["clientId"], credentials["clientSecret"])
    if existing != ("", "") and not all(hmac.compare_digest(a, b) for a, b in zip(existing, requested)):
        raise RuntimeError("Different or incomplete YouTube credentials already configured; refused")
    for key in KEYS[2:]:
        if values.get(key, "").lower() not in ("", "true", "false"):
            raise RuntimeError("Unexpected existing YouTube flag")
    replacements = {KEYS[0]: requested[0], KEYS[1]: requested[1], KEYS[2]: "true", KEYS[3]: "true"}
    for key in KEYS:
        line = key + "=" + replacements[key] + "\n"
        if key in indexes:
            lines[indexes[key]] = line
        else:
            if lines and not lines[-1].endswith(("\n", "\r")):
                lines[-1] += "\n"
            lines.append(line)
    return "".join(lines).encode(), values


RUNTIME_CHECK = r'''const fs=require("node:fs");const expected=JSON.parse(fs.readFileSync(0,"utf8"));const e=process.env;const empty=v=>!v;console.log(JSON.stringify({pairAbsent:empty(e.YOUTUBE_OAUTH_CLIENT_ID)&&empty(e.YOUTUBE_OAUTH_CLIENT_SECRET),pairMatches:e.YOUTUBE_OAUTH_CLIENT_ID===expected.clientId&&e.YOUTUBE_OAUTH_CLIENT_SECRET===expected.clientSecret,commentsEnabled:e.YOUTUBE_COMMENT_REPLIES_ENABLED==="true",liveEnabled:e.YOUTUBE_LIVE_CHAT_ENABLED==="true",apiUrlMatches:e.API_URL==="https://api.nexadly.com",schemaExternal:e.NEXAFLOW_SCHEMA_MODE==="external",modeMatches:e.APP_MODE===expected.mode}));'''


def runtime_metadata(credentials):
    checks = {}
    for service in SERVICES:
        # Input travels via stdin, never argv or a temporary credential file.
        text = command(["docker", "exec", "-i", CONTAINERS[service], "node", "-e", RUNTIME_CHECK], input_text=json.dumps({**credentials, "mode": service}))
        try:
            value = json.loads(text)
        except ValueError:
            raise RuntimeError("Runtime metadata validation failed") from None
        required = {"pairAbsent", "pairMatches", "commentsEnabled", "liveEnabled", "apiUrlMatches", "schemaExternal", "modeMatches"}
        if set(value) != required or any(type(item) is not bool for item in value.values()) or not all(value[key] for key in ("apiUrlMatches", "schemaExternal", "modeMatches")):
            raise RuntimeError("Unexpected runtime configuration metadata")
        checks[service] = value
    return checks


def check_initial_runtime(checks, parsed):
    absent = not parsed.get(KEYS[0]) and not parsed.get(KEYS[1])
    for value in checks.values():
        if not value["pairAbsent" if absent else "pairMatches"] or value["commentsEnabled"] != (parsed.get(KEYS[2], "").lower() == "true") or value["liveEnabled"] != (parsed.get(KEYS[3], "").lower() == "true"):
            raise RuntimeError("Environment file and running services differ; inspect before configuring")


def verify_configured(checks):
    if not all(value["pairMatches"] and value["commentsEnabled"] and value["liveEnabled"] for value in checks.values()):
        raise RuntimeError("YouTube runtime credential/flag validation failed")


def save_snapshot(raw, target, saved):
    path = BACKUP / "snapshot.json"
    if path.exists():
        snapshot = json.loads(safe_file(path).read_bytes())
        if snapshot.get("release") != str(RELEASE) or snapshot.get("beforeSha256") != digest(raw) or snapshot.get("afterSha256") != digest(target) or snapshot.get("baseline") != saved:
            raise RuntimeError("Existing configuration snapshot differs; inspect before proceeding")
        if digest(safe_file(BACKUP / "production.env.before").read_bytes()) != snapshot["beforeSha256"]:
            raise RuntimeError("Original environment backup damaged")
        return snapshot
    if any(path.name != ".install.lock" for path in BACKUP.iterdir()):
        raise RuntimeError("Incomplete configuration backup directory")
    atomic_write(BACKUP / "production.env.before", raw)
    snapshot = {"release": str(RELEASE), "beforeSha256": digest(raw), "afterSha256": digest(target), "baseline": saved, "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
    atomic_write(path, (json.dumps(snapshot, indent=2) + "\n").encode())
    return snapshot


def pin_images(images):
    for service in SERVICES:
        existing = command(["docker", "image", "inspect", PINS[service], "--format", "{{.Id}}"], allow_missing=True)
        if existing is not None and existing != images[service]:
            raise RuntimeError("Per-service original image tag already differs")
    for service in SERVICES:
        command(["docker", "image", "tag", images[service], PINS[service]])
    override = {"services": {service: {"image": PINS[service], "pull_policy": "never"} for service in SERVICES}}
    path = BACKUP / "runtime-images.override.json"
    data = (json.dumps(override, indent=2) + "\n").encode()
    if path.exists():
        if safe_file(path).read_bytes() != data:
            raise RuntimeError("Existing bounded image override differs")
    else:
        atomic_write(path, data)
    return path


def recreate(override):
    argv = ["docker", "compose", "--project-name", "nexaflow", "--env-file", str(ENV_FILE), "-f", "deploy/vps/docker-compose.prod.yml", "-f", str(override), "up", "-d", "--no-deps", "--no-build", "--force-recreate", "--pull", "never", "api", "worker"]
    command(argv)


def wait_running(images):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        api = command(["docker", "inspect", CONTAINERS["api"], "--format", "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}"])
        worker = identity("worker")
        if api.startswith(("exited", "dead")) or api.endswith(" unhealthy") or worker["status"] in ("exited", "dead"):
            raise RuntimeError("API/worker startup failed")
        if api == "running healthy" and worker["status"] == "running":
            if any(identity(service)["image"] != images[service] for service in SERVICES):
                raise RuntimeError("API/worker image identity changed")
            only_one_worker()
            return
        time.sleep(2)
    raise RuntimeError("API health and worker running status not confirmed")


def rollback(snapshot, override):
    saved = snapshot["baseline"]
    verify_untouched(saved, allow_missing_worker=True)
    current = digest(safe_file(ENV_FILE).read_bytes())
    if current not in (snapshot["beforeSha256"], snapshot["afterSha256"]):
        raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_ENV; private original backup retained")
    for service in SERVICES:
        value = identity(service, allow_missing=True)
        if value is not None and value["image"] != saved["images"][service]:
            raise RuntimeError("ROLLBACK_REFUSED_CONCURRENT_IMAGE")
    before = safe_file(BACKUP / "production.env.before").read_bytes()
    if digest(before) != snapshot["beforeSha256"]:
        raise RuntimeError("Original environment backup damaged")
    atomic_write(ENV_FILE, before)
    recreate(override)
    wait_running(saved["images"])
    verify_untouched(saved)
    if digest(ENV_FILE.read_bytes()) != snapshot["beforeSha256"]:
        raise RuntimeError("Environment restore verification failed")
    print("ORIGINAL_ENV_AND_DISTINCT_API_WORKER_IMAGES_RESTORED", flush=True)


def install(credentials, saved):
    raw = safe_file(ENV_FILE).read_bytes()
    target, parsed = desired_env(raw, credentials)
    checks = runtime_metadata(credentials)
    if raw == target:
        if stat.S_IMODE(ENV_FILE.stat().st_mode) != 0o600:
            raise RuntimeError("Configured environment file permissions must be 600")
        verify_configured(checks)
        verify_untouched(saved)
        print("YOUTUBE_ALREADY_CONFIGURED_AND_VERIFIED", flush=True)
        return
    check_initial_runtime(checks, parsed)
    snapshot = save_snapshot(raw, target, saved)
    override = pin_images(saved["images"])
    verify_untouched(saved)
    if ENV_FILE.read_bytes() != raw or any(identity(service)["image"] != saved["images"][service] for service in SERVICES):
        raise RuntimeError("Environment or service changed during preflight")
    try:
        atomic_write(ENV_FILE, target)
        print("ENV_UPDATED; RECREATING_API_AND_EXISTING_WORKER_ONLY", flush=True)
        recreate(override)
        wait_running(saved["images"])
        verify_configured(runtime_metadata(credentials))
        verify_untouched(saved)
        if digest(ENV_FILE.read_bytes()) != snapshot["afterSha256"] or stat.S_IMODE(ENV_FILE.stat().st_mode) != 0o600:
            raise RuntimeError("Environment changed or permissions invalid after install")
        receipt = {"status": "configured", "sourcePayloadSha256": YOUTUBE_SHA, "images": saved["images"], "checks": {"credentialsMatch": True, "commentsEnabled": True, "liveEnabled": True}, "verifiedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
        atomic_write(BACKUP / "result.json", (json.dumps(receipt, indent=2) + "\n").encode())
        print("YOUTUBE_CONFIGURED_API_HEALTHY_WORKER_RUNNING; WEB_SOURCE_APK_UNCHANGED", flush=True)
    except BaseException:
        print("CONFIGURATION_FAILED; RESTORING_ORIGINAL_ENV_AND_SERVICE_IMAGES", file=sys.stderr, flush=True)
        rollback(snapshot, override)
        atomic_write(BACKUP / "result.json", (json.dumps({"status": "rolled_back", "sourcePayloadSha256": YOUTUBE_SHA}) + "\n").encode())
        raise


def main():
    os.umask(0o077)
    if os.geteuid() != 0:
        raise RuntimeError("Use authenticated root console")
    if TARGET_IP not in subprocess.check_output(["hostname", "-I"], text=True).split():
        raise RuntimeError("Wrong VPS")
    saved = baseline()
    if BACKUP.is_symlink() or any(path.is_symlink() for path in BACKUP.parents):
        raise RuntimeError("Unsafe private backup directory")
    BACKUP.mkdir(mode=0o700, parents=True, exist_ok=True)
    if BACKUP.stat().st_uid != 0:
        raise RuntimeError("Configuration backup directory must be root-owned")
    os.chmod(BACKUP, 0o700)
    with (BACKUP / ".install.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another YouTube configuration installer is active") from None
        credentials = read_credentials()
        install(credentials, saved)


if __name__ == "__main__":
    try:
        main()
    except BaseException as error:
        print("YOUTUBE_CONFIG_INSTALL_FAILED:", str(error), file=sys.stderr, flush=True)
        raise SystemExit(1)
