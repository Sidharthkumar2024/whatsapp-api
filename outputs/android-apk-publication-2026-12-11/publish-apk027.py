#!/usr/bin/env python3
import base64,gzip,json
P=json.loads(gzip.decompress(base64.b64decode('H4sIAAAAAAAC/9VYC3PbNhL+KxglM016pgSSIAm41/Yc22k94yS+yNe0M55TQWAhsaYIliAtqzn/91uIkiMlcV7X3ow9tkQvgG+x375AvB7I+nKw/3qQL1twg/2QsljQNIn2BrVUl3IKg/2BsvNhBdfSlHYxlMWwbuCqgMVgb+BmMkpSnJJJk2tuKM1EYnIVhUwmkYiYopkxCdOJCKM0SzMhgIahBJHTWBjDlFCMA008VjGtimp6CE1bmELJFsY/HvToRqo0zFiiFRU0znhqcgEa0kiKNMpjIUwWM9Se56nhQuQ8jqM0zVApjeNcKES/gsYVtkIwOoyG2RvJodVoI7/Z80z8BE2vGwfGG9tSziWLaUp5pHKTCBNxnbAoNgL3FApqtJQKQiXzNBdhGqWChpAB5UnIDEX0vYGSWi8PTAsN4j0gz5HMp0gmuegiGjJy6IcJsopbAlI39npJHjkkowTy09l4j8iyDIoqsBU8vqge4C85nwE5ODshstJkATmZWdc60uFy2bU2GI9PyVUhySm0XzlyXKlmWbfDtaK6UJeOtIigkGyP5qeOn58QW5F9xuIhGbfIP3nkx8nfyMHhs2MilbJd1T4mZXEFjhRVj+ARJ1q20uMcWXUJDbmyZTeHjXWl9abgbNluRuYgK4cGB4VznR80jZ0TpxrZqpm3yYMtbfdVWZK8a7yqxnbT2a49pPGbLIt50brhmpdfXz88evHs4OT5BNm5+XVvS/Dq+MlagEOTf52Nz18eHzxbi3BwS+SRMOqh35deWRWgoLZIMFRX6B0AMsQnTAarO+UD5jHuwS98CZ2TObpOg5FdiW4xtiEzkBrdu3IYUgnOITFTv+9HCDzH5eQ1rm+hUhiRZPpHUZM/XKu9rF+LTmkK1QbnDZJX26YNxqC6pmiX5GIwl9cBZuu3cZjEKaX0G3SQKjsN4y4/snNZVO5isIX1c3BoK1SGcMsaghe1t8AhUGVdVRizM/klGGgapODMloVarmYFzUa4mEEVaLuopg3O7heiab05F63t2rprCZqCT70I+ZhjMJiixIzYzLtoF42syW/OVhtBA7934Nrv0EiCT83yzdyLVkMJ6H7P1jtC58P33akzzCOopu+OtPYSqneksy4fXvmKsJzsTLjpH9ZfJaZtSU6eP33h/0ehl1ePXF0WbYCpufZrMfcuI72vveAfmKizM/SZI7VsZ2SEnGFS9V+jr8nIF8Su3nx7Sb+ZANCdJRk14KANauncwjaajDzeaGotVo2RQktzLOBbTtzS90F/9g5cF6NJX4zeyo+NGxC5bGcT757RjqTA0GquZElC6nYGkAbAMCCx2ybrAfkBKrRNYcrUpV3OMS4dFqPSF8VVCKwq1bot9PmEiEWDdFammHYN6L4CYjqtiXYFzhy9fnh4cHT0y2R8dnpyPhmfnB+P90uYSrUMFovFcFW9bu5Y8+pHnD45PXhyfLpaub+Y4XhQyhzKQBerHNe3EN6K4M/88YC+wnu7KjmHv0DBTq18f5j6QF15s5LlGY7I8nAG6nIVspMGpnBdk0ffF4//PZpspo02Z4XRo23GvB3/mcsKI1AHPnYxFxt8kHr5ePT9wz7osK5hfXyvRkZZv58H5PgajyBYQHHbWFAb7AEWQ1xjyXMF1s6/YyMp6va7PVL5KPatSlakMI1805SOjp//0oP9HDz1A7clsHDESQPY9jD2W1AYiXLq6yeygtly+RumlW9Z1qMuewyfWmhKidGpCXYqH6SrfjcvsBRh6cBI9kUfe9YPx+c+SrcK8a76i8Fqa4ONrX3Ldl2N9aQP/YVsvLHbDWWGHyWOvoJ87JtVS7p6VY17VW8n807/2ySzb1y/dwWy2a7PFq3F9JPYkHOL9ekM/TdtYPzP05XKl4ApMHy3Dqwc+r8Vgz89jV6tD0h/dRr5E8bdaYSsNbbQZ52bnfUnaBpl69rv26cPYjfyZ8PAHw6D9aRgdWAd4ul0FTUrT5M7wNaubKxtCfYLfyy7zcbgVsetE3z8bR8DiPRR1h9/R1eVHq61DNfvAoFs1AxPf+8FOCowebGC4loMYtm2GDm+kH/j+zx46r/9kG2D9dEA504cxgs2oj4otrk7lV2lNgZ/InXpHdTtYt1L5tJPZ+6kyu31x4lbTdvRwe6gbwfw3rB3l32fzSGN4s+iMf4EGj3mPWYy/hImbee+JCqjj9K5BXyPOY0+k9ODZp6yLyE0RCtw6Ydo3cG+x5xum/pJzB7iyxSe+D6v7YR3UPkW2L3sO+Gnc/d5pNG7jjn3mS36cbb+j2/bO7eRt3ecIhRUpVEShWlEEyNTHsksVZSnIjMx58DSKKRpAkA5izLjLzlZyngoI5VpSjeoTwBfUOBJf5nMUhruyG/VSRVzLZiRKstSyGTEBI814osUaEKVBMmExN3IRBjKVKqFFCKNZcxNQiOO6vBNsjDg2reRMwgpTzTLWBSrJDRxnsZcRAb3rnXEk0ykIcu1STLDWJbpWAPugFKdK55Jf1VsS33w1qV4HAvOmNi68NZppJjMJdWGGdQFJtOKI1NhJNOQmlwkSugwVoiPq6VgktHQpDlPTE4jNrjxN+xLH69vLppVaMI8T7mMgIdC8zzkSnIKTCOJMZeaJjKSCU+RewEZj0yYZSLJ4xT/In+J3ofdLSKFkHPEQN24VsWhojJPOFUAcZKEWkOCb8MR13nMKE2YinNOuVJUqUToWHhEzLWX/X0/sltjhF6BHtz8FyvH6qs5GAAA')))
"""Guarded exact-path APK publication; never recreate a container."""
import fcntl
import hashlib
import json
import os
import stat
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

BASE = Path("/opt/nexaflow/releases/76891c3cf2359679c8bb612d543284f7507f9c25")
C = BASE / "deploy/vps/Caddyfile"
M = BASE / ".nexaflow-reviewed-source.json"
E = Path("/etc/nexaflow/production.env")
D = Path("/root/nexaflow-migration/android-preview-027-20261211")
VOLUME = Path("/var/lib/docker/volumes/nexaflow_caddy_data/_data")
APK = VOLUME / "nexaflow-downloads/downloads/Nexa-Flow-Preview-0.2.7.apk"
OLD_APK = VOLUME / "nexaflow-downloads/downloads/Nexa-Flow-Preview-0.2.6.apk"
SERVICES = ("api", "web", "worker", "caddy")
MIME = "application/vnd.android.package-archive"
PREFLIGHT = sys.argv[1:] == ["--preflight"]
if sys.argv[1:] not in [[], ["--preflight"]]:
    raise RuntimeError("Use no argument to publish, or --preflight for guarded readiness only")


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(value):
    return hashlib.sha256(value).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def regular(path):
    require(path.is_file() and not any(item.is_symlink() for item in [path, *path.parents]), "Unexpected protected path")
    return path.read_bytes()


def metadata(path, content_times=False):
    value = path.stat()
    result = {"device": value.st_dev, "inode": value.st_ino, "mode": stat.S_IMODE(value.st_mode), "uid": value.st_uid, "gid": value.st_gid}
    if content_times:
        result.update({"size": value.st_size, "mtimeNs": value.st_mtime_ns, "ctimeNs": value.st_ctime_ns})
    return result


def file_hash(path):
    require(path.is_file() and not any(item.is_symlink() for item in [path, *path.parents]), "APK path is not a protected regular file")
    hasher = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def private_write(path, value):
    require(not path.exists() and not path.is_symlink(), "Private backup or receipt already exists")
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "wb") as stream:
        stream.write(value); stream.flush(); os.fsync(stream.fileno())


def command(args, data=None):
    result = subprocess.run(args, input=data, capture_output=True)
    require(result.returncode == 0, "Required Caddy/Docker command failed; publication stopped")
    return result.stdout


def inspect(service):
    value = json.loads(command(["docker", "inspect", "nexaflow-" + service + "-1"]))[0]
    require(value["State"]["Running"], "Required container is not running: " + service)
    return value


def identity(service):
    value = inspect(service)
    return {"id": value["Id"], "image": value["Image"], "startedAt": value["State"]["StartedAt"], "configSha256": digest(canonical({key: value[key] for key in ["Config", "HostConfig", "Mounts"]}))}


def caddy_command(*args, data=None):
    return command(["docker", "exec", *( ["-i"] if data is not None else [] ), "nexaflow-caddy-1", *args], data)


def active_config_hash():
    raw = caddy_command("wget", "-qO-", "http://127.0.0.1:2019/config/")
    return digest(canonical(json.loads(raw)))


def adapted_config_hash(path):
    return digest(canonical(json.loads(caddy_command("caddy", "adapt", "--config", path, "--adapter", "caddyfile"))))


def validate_temporary():
    # Same /etc/caddy directory makes relative `import sites/...` resolve
    # exactly as the bound production file, rather than against /tmp.
    path = "/etc/caddy/.nexaflow-preview-027-" + P["payloadSha256"][:16] + ".Caddyfile"
    caddy_command("sh", "-c", 'test ! -e "$1" && umask 077 && cat > "$1"', "sh", path, data=P["caddyAfter"].encode())
    try:
        caddy_command("caddy", "validate", "--config", path, "--adapter", "caddyfile")
        return adapted_config_hash(path)
    finally:
        caddy_command("rm", "--", path)


def in_place(path, value, expected, state, allowed):
    """Preserve the file bind's inode and account for a partial own write."""
    require(metadata(path) == state and digest(regular(path)) == expected, "Concurrent protected-file drift; write refused")
    descriptor = os.open(path, os.O_RDWR | os.O_NOFOLLOW)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        old = os.pread(descriptor, os.fstat(descriptor).st_size, 0)
        require(os.fstat(descriptor).st_ino == state["inode"] and digest(old) == expected, "Protected inode/content changed")
        position = 0
        while position < len(value):
            written = os.pwrite(descriptor, value[position:], position)
            require(written > 0, "Protected file write stalled")
            position += written
            interim = value[:position] + old[position:]
            allowed.add(digest(interim))
        os.ftruncate(descriptor, len(value))
        allowed.add(digest(value))
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    require(metadata(path) == state and regular(path) == value, "In-place write verification failed")


def manifest_after(before):
    value = json.loads(before)
    name = "deploy/vps/Caddyfile"
    require(value.get("files", {}).get(name) == {"sha256": P["caddyBeforeSha256"], "bytes": P["caddyBeforeBytes"]}, "Tracked Caddy manifest preimage differs")
    require("androidPreview027Publication" not in value, "Publication manifest metadata already exists")
    value["files"][name] = {"sha256": P["caddyAfterSha256"], "bytes": len(P["caddyAfter"].encode())}
    value["androidPreview027Publication"] = {"payloadSha256": P["payloadSha256"], "apkSha256": P["apk"]["sha256"], "apkBytes": P["apk"]["bytes"], "version": "0.2.7", "versionCode": 8, "path": "/downloads/Nexa-Flow-Preview-0.2.7.apk"}
    return (json.dumps(value, indent=2) + "\n").encode()


def guards(caddy_allowed, manifest_allowed, active_allowed):
    require(Path("/opt/nexaflow/current").resolve() == BASE, "Active release changed")
    require(digest(regular(E)) == saved["environmentSha256"], "Production environment changed")
    require(all(identity(service) == saved["containers"][service] for service in SERVICES), "A container identity/image/configuration changed")
    require(metadata(C) == saved["caddyMetadata"] and digest(regular(C)) in caddy_allowed, "Caddy source inode/metadata/content drift")
    require(metadata(M) == saved["manifestMetadata"] and digest(regular(M)) in manifest_allowed, "Unknown source manifest drift")
    require(metadata(APK, True) == saved["apkMetadata"] and metadata(OLD_APK, True) == saved["oldApkMetadata"], "APK files changed during publication")
    require(active_config_hash() in active_allowed, "Unknown active Caddy configuration drift")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


def public_proof(path, expected_bytes, expected_sha, local_file, full=True):
    url = "https://whatsapp.nexadly.com" + path + "?release=" + expected_sha[:16]
    opener = urllib.request.build_opener(NoRedirect())
    headers = {"User-Agent": "NexaFlow-Release-Verification/0.2.7", "Accept-Encoding": "identity", "Cache-Control": "no-cache"}
    with opener.open(urllib.request.Request(url, method="HEAD", headers=headers), timeout=20) as response:
        require(response.status == 200 and int(response.headers.get("Content-Length", "-1")) == expected_bytes and response.headers.get_content_type() == MIME, "APK HEAD status/length/type mismatch")
        require(local_file.name in response.headers.get("Content-Disposition", ""), "APK download filename mismatch")
    count = min(expected_bytes, 1024)
    with opener.open(urllib.request.Request(url, headers={**headers, "Range": f"bytes=0-{count - 1}"}), timeout=20) as response:
        require(response.status == 206 and response.headers.get("Content-Range") == f"bytes 0-{count - 1}/{expected_bytes}" and response.headers.get_content_type() == MIME, "APK range status/type/total mismatch")
        body = response.read(count + 1)
        with local_file.open("rb") as stream:
            require(len(body) == count and body == stream.read(count), "APK range content mismatch")
    result = {"url": url.split("?")[0], "headStatus": 200, "contentLength": expected_bytes, "contentType": MIME, "rangeStatus": 206, "rangeBytes": count}
    if full:
        hasher, total, started = hashlib.sha256(), 0, time.monotonic()
        with opener.open(urllib.request.Request(url, headers=headers), timeout=20) as response:
            require(response.status == 200 and int(response.headers.get("Content-Length", "-1")) == expected_bytes and response.headers.get_content_type() == MIME, "Full APK response mismatch")
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                require(total <= expected_bytes and time.monotonic() - started <= 180, "Full APK transfer exceeded bounds")
                hasher.update(chunk)
        require(total == expected_bytes and hasher.hexdigest() == expected_sha, "Full public APK hash/bytes mismatch")
        result["sha256"] = hasher.hexdigest()
    return result


def rollback(caddy_allowed, manifest_allowed, active_allowed):
    guards(caddy_allowed, manifest_allowed, active_allowed)
    old_caddy, old_manifest = regular(D / "Caddyfile.before"), regular(D / "manifest.before.json")
    require(digest(old_caddy) == P["caddyBeforeSha256"] and digest(old_manifest) == P["manifestBeforeSha256"], "Rollback backup damaged")
    in_place(C, old_caddy, digest(regular(C)), saved["caddyMetadata"], caddy_allowed)
    in_place(M, old_manifest, digest(regular(M)), saved["manifestMetadata"], manifest_allowed)
    caddy_command("caddy", "validate", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile")
    caddy_command("caddy", "reload", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile")
    guards({P["caddyBeforeSha256"]}, {P["manifestBeforeSha256"]}, {saved["activeConfigBeforeSha256"]})
    public_proof("/downloads/Nexa-Flow-Preview-0.2.6.apk", P["oldApk"]["bytes"], P["oldApk"]["sha256"], OLD_APK, full=False)


require(P.get("rootReview") == "approved", "Root publication review is pending")
require(digest(canonical({key: value for key, value in P.items() if key != "payloadSha256"})) == P["payloadSha256"], "Publication payload integrity mismatch")
require(os.geteuid() == 0, "Root required")
require("129.121.186.160" in command(["hostname", "-I"]).decode().split(), "Wrong VPS")
require(P["apk"]["version"] == "0.2.7" and P["apk"]["versionCode"] == 8 and P["apk"]["package"] == "com.nexaflow.ai.preview" and P["apk"]["signingCertificateSHA256"] == "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c", "Unexpected APK identity proof")
require(not D.exists() and not D.is_symlink(), "Publication directory already exists; inspect its receipt before retry")
lock = open("/run/nexaflow-apk027-publication.lock", "w")
fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
caddy = inspect("caddy")
require(caddy["Image"] == "sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0", "Caddy image changed")
require(any(mount.get("Source") == str(C) and mount.get("Destination") == "/etc/caddy/Caddyfile" and mount.get("Type") == "bind" for mount in caddy["Mounts"]), "Unexpected Caddy file bind")
require(any(mount.get("Source") == str(VOLUME) and mount.get("Destination") == "/data" and mount.get("Name") == "nexaflow_caddy_data" for mount in caddy["Mounts"]), "Unexpected Caddy data volume")
require("DOMAIN_WEB=whatsapp.nexadly.com" in caddy["Config"].get("Env", []), "Unexpected APK public hostname")
before_caddy, before_manifest = regular(C), regular(M)
require(digest(before_caddy) == P["caddyBeforeSha256"] and len(before_caddy) == P["caddyBeforeBytes"], "Exact Caddy preimage required")
require(digest(before_manifest) == P["manifestBeforeSha256"], "Exact reviewed-source manifest preimage required")
require(digest(P["caddyAfter"].encode()) == P["caddyAfterSha256"] and "/downloads/Nexa-Flow-Preview-0.2.7.apk" not in before_caddy.decode(), "Invalid or already-present APK route")
require(metadata(APK, True)["size"] == P["apk"]["bytes"] and file_hash(APK) == P["apk"]["sha256"], "Transferred APK hash/size mismatch")
require(metadata(OLD_APK, True)["size"] == P["oldApk"]["bytes"] and file_hash(OLD_APK) == P["oldApk"]["sha256"], "Previous APK hash/size mismatch")
saved = {"containers": {service: identity(service) for service in SERVICES}, "environmentSha256": digest(regular(E)), "caddyMetadata": metadata(C), "manifestMetadata": metadata(M), "apkMetadata": metadata(APK, True), "oldApkMetadata": metadata(OLD_APK, True), "activeConfigBeforeSha256": active_config_hash()}
require(saved["activeConfigBeforeSha256"] == adapted_config_hash("/etc/caddy/Caddyfile"), "Running Caddy configuration differs from the bound file; publication refused")
after_manifest = manifest_after(before_manifest)
after_manifest_hash = digest(after_manifest)
target_active_hash = validate_temporary()
guards({P["caddyBeforeSha256"]}, {P["manifestBeforeSha256"]}, {saved["activeConfigBeforeSha256"]})
public_proof("/downloads/Nexa-Flow-Preview-0.2.6.apk", P["oldApk"]["bytes"], P["oldApk"]["sha256"], OLD_APK, full=False)
if PREFLIGHT:
    print(json.dumps({"status": "preflight_passed", "payloadSha256": P["payloadSha256"], "apkSha256": P["apk"]["sha256"], "apkBytes": P["apk"]["bytes"], "caddyBeforeSha256": P["caddyBeforeSha256"], "caddyAfterSha256": P["caddyAfterSha256"], "manifestBeforeSha256": P["manifestBeforeSha256"], "configValidated": True, "productionConfigChanged": False}))
    raise SystemExit(0)
D.mkdir(mode=0o700)
private_write(D / "Caddyfile.before", before_caddy)
private_write(D / "manifest.before.json", before_manifest)
private_write(D / "baseline.json", json.dumps(saved).encode())
caddy_allowed, manifest_allowed = {P["caddyBeforeSha256"]}, {P["manifestBeforeSha256"]}
active_allowed = {saved["activeConfigBeforeSha256"], target_active_hash}
try:
    in_place(C, P["caddyAfter"].encode(), P["caddyBeforeSha256"], saved["caddyMetadata"], caddy_allowed)
    in_place(M, after_manifest, P["manifestBeforeSha256"], saved["manifestMetadata"], manifest_allowed)
    guards({P["caddyAfterSha256"]}, {after_manifest_hash}, {saved["activeConfigBeforeSha256"]})
    caddy_command("caddy", "validate", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile")
    caddy_command("caddy", "reload", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile")
    guards({P["caddyAfterSha256"]}, {after_manifest_hash}, {target_active_hash})
    new_proof = public_proof("/downloads/Nexa-Flow-Preview-0.2.7.apk", P["apk"]["bytes"], P["apk"]["sha256"], APK)
    old_proof = public_proof("/downloads/Nexa-Flow-Preview-0.2.6.apk", P["oldApk"]["bytes"], P["oldApk"]["sha256"], OLD_APK, full=False)
    require(file_hash(APK) == P["apk"]["sha256"] and file_hash(OLD_APK) == P["oldApk"]["sha256"], "Final on-disk APK hash mismatch")
    guards({P["caddyAfterSha256"]}, {after_manifest_hash}, {target_active_hash})
    private_write(D / "result.json", json.dumps({"status": "published", "payloadSha256": P["payloadSha256"], "reviewSha256": P["reviewSha256"], "apk": P["apk"], "http": new_proof, "previous026": old_proof, "caddyAfterSha256": P["caddyAfterSha256"], "manifestAfterSha256": after_manifest_hash, "activeCaddyConfigSha256": target_active_hash, "unchangedContainers": saved["containers"], "environmentUnchanged": True, "portalLinksChanged": False, "phoneAccepted": False}).encode())
    print("APK027_PUBLISHED", flush=True)
except BaseException:
    try:
        rollback(caddy_allowed, manifest_allowed, active_allowed)
    except BaseException:
        private_write(D / "result.json", json.dumps({"status": "rollback_refused_or_failed", "payloadSha256": P["payloadSha256"], "manualInspectionRequired": True}).encode())
        raise
    private_write(D / "result.json", json.dumps({"status": "rolled_back", "payloadSha256": P["payloadSha256"], "apkRetainedForInspection": True}).encode())
    raise
