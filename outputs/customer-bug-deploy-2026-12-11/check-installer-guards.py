"""Exercise actual installer functions with local temporary sources and captured receipt schemas."""
import ast
import copy
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parent
BASELINE = json.loads((OUT / "production-baseline.json").read_bytes())
TREE = ast.parse((OUT / "installer.pyfrag").read_text())
FUNCTIONS = ast.Module(body=[node for node in TREE.body if isinstance(node, ast.FunctionDef)], type_ignores=[])
count = 0


def fixture(root, phase="after"):
    ns = {"hashlib": hashlib, "json": json, "os": os, "Path": Path, "subprocess": subprocess}
    exec(compile(FUNCTIONS, "customer-bugs-installer-functions", "exec"), ns)
    release, backup = root / "release", root / "backup"
    release.mkdir(); backup.mkdir()
    old_path, new_path = "apps/api/src/existing.ts", "apps/web/src/lib/added.ts"
    files = [{"path": old_path, "before": ns["digest"](b"before"), "after": ns["digest"](b"after"), "content": "after"}, {"path": new_path, "before": None, "after": ns["digest"](b"added"), "content": "added"}]
    for row in files:
        p = release / row["path"]; p.parent.mkdir(parents=True, exist_ok=True)
        if row["before"] is not None:
            p.write_bytes(b"before" if phase == "before" else b"after"); os.chmod(p, 0o640)
            b = backup / "sources" / row["path"]; b.parent.mkdir(parents=True, exist_ok=True); b.write_bytes(b"before")
        elif phase == "after": p.write_bytes(b"added"); os.chmod(p, 0o644)
    deps = {}
    for name in ["apps/web/src/lib/api.ts", "apps/api/src/services/campaign.service.ts", "deploy/vps/Caddyfile"]:
        p = release / name; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(b"preserved " + name.encode()); deps[name] = ns["digest"](p.read_bytes())
    manifest = {"files": {old_path: {"sha256": files[0]["before"], "bytes": 6}, **{n: {"sha256": h, "bytes": len((release / n).read_bytes())} for n, h in deps.items()}}, "androidPreview027Publication": copy.deepcopy(BASELINE["manifest"]["androidPreview027Publication"]), "futureUnknownPatch": {"keep": ["byte-equivalent metadata", 17]}}
    old = (json.dumps(manifest, indent=2) + "\n").encode()
    m = release / "manifest.json"; m.write_bytes(old); os.chmod(m, 0o600)
    (backup / "manifest.before.json").write_bytes(old)
    env = root / "environment"; env.write_bytes(b"private fixture environment")
    apk = root / "published.apk"; apk.write_bytes(b"published APK fixture")
    p = {"files": files, "dependencies": deps, "manifestBeforeSha256": ns["digest"](old), "androidPublication": manifest["androidPreview027Publication"], "payloadSha256": "payload", "reviewSha256": "review", "baseline": copy.deepcopy({key: BASELINE[key] for key in ["containers", "contracts", "localTags", "activeCaddyConfigSha256"]}), "receiptHashes": {}, "apiBeforeProofFiles": {old_path: files[0]["before"]}, "apiAfterProofFiles": {old_path: files[0]["after"]}, "workerProofFiles": {"worker.ts": "worker-hash"}, "priorWebSourceSha256": "old-web", "priorBuildContextSha256": "old-context", "webSourceSha256": "new-web", "apiSourceSha256": "new-api"}
    p["baseline"]["environmentSha256"] = ns["digest"](env.read_bytes())
    p["baseline"]["apks"] = {str(apk): {"bytes": apk.stat().st_size, "sha256": ns["digest"](apk.read_bytes())}}
    active = {"active": "reviewed-caddy-config"}; p["baseline"]["activeCaddyConfigSha256"] = ns["digest"](ns["canonical"](active))
    for original, record in BASELINE["receipts"].items():
        path = root / "receipts" / original.removeprefix("/"); path.parent.mkdir(parents=True, exist_ok=True)
        data = copy.deepcopy(record["data"])
        if original.endswith("android-preview-027-20261211/recovery-result.json"): data["manifestAfterSha256"] = p["manifestBeforeSha256"]
        raw = json.dumps(data).encode(); path.write_bytes(raw); p["receiptHashes"][str(path)] = ns["digest"](raw)
        if original.endswith("home-whatsapp-token-20261210/result.json"):
            p["uiReceipt"] = str(path); p["priorPayloadSha256"] = data["payloadSha256"]; p["priorReviewSha256"] = data["reviewSha256"]
        if original.endswith("auth-session-refresh-20261210/result.json"): p["authReceipt"] = str(path)
        if original.endswith("admin-inbox-feedback-20261210/result.json"): p["combinedReceipt"] = str(path)
        if original.endswith("android-preview-027-20261211/recovery-result.json"): p["apkReceipt"] = str(path)
    p["buildContextSha256"] = ns["digest"](ns["canonical"]({**deps, **{row["path"]: row["after"] for row in files}}))
    current = copy.deepcopy(p["baseline"]["containers"])
    for s in ["api", "web"]:
        if phase == "after": current[s] = {**current[s], "id": "candidate-" + s, "image": "candidate-image-" + s}
    calls = []
    def compose(*args):
        calls.append(args)
        for s in ["api", "web"]: current[s] = {**p["baseline"]["containers"][s], "id": "restored-" + s}
    saved = {**copy.deepcopy(p["baseline"]), "manifestState": ns["file_metadata"](m), "sourceStates": {row["path"]: ns["file_metadata"](release / row["path"]) if (release / row["path"]).exists() else {"mode": 0o644, "uid": (release / row["path"]).parent.stat().st_uid, "gid": (release / row["path"]).parent.stat().st_gid} for row in files}}
    (backup / "baseline.json").write_text(json.dumps(saved))
    ns.update({"P": p, "R": release, "D": backup, "M": m, "E": env, "saved": saved, "old_manifest": old, "SERVICES": ("api", "web"), "Path": lambda value: release if str(value) == "/opt/nexaflow/current" else Path(value), "identity": lambda s, **kw: current[s], "inspect": lambda s, **kw: s, "service_contract": lambda s: saved["contracts"][s], "image_id": lambda tag: p["baseline"]["localTags"].get(tag), "run": lambda args: json.dumps(active), "compose": compose, "wait_services": lambda images: calls.append(("wait", images)), "runtime_mode": lambda: None})
    patched = ns["patched_manifest"](old); ns["patched"] = patched
    if phase == "after": m.write_bytes(patched)
    return ns, current, calls, apk, active


def check(ok):
    global count
    assert ok
    count += 1


for phase in ["before", "after"]:
    with tempfile.TemporaryDirectory(prefix="customer-guard-", dir=OUT) as tmp:
        ns, current, calls, apk, active = fixture(Path(tmp), phase)
        ns["predecessor_guard"]()  # Actual captured web/unchangedApi/unchangedWorker schema.
        ns["preserved_guard"](); ns["metadata_guard"](); ns["sources"](phase)
        before_doc, after_doc = json.loads(ns["old_manifest"]), json.loads(ns["patched"])
        check(all(after_doc[k] == v for k, v in before_doc.items() if k != "files"))
        check(after_doc["androidPreview027Publication"] == BASELINE["manifest"]["androidPreview027Publication"])
        check(after_doc["futureUnknownPatch"] == before_doc["futureUnknownPatch"] and len(after_doc["files"]) == len(before_doc["files"]) + 1)
        if phase == "after": ns["context_guard"]()

for kind in ["auth-source", "campaign-source", "caddy-source", "environment", "receipt", "worker", "caddy", "active-caddy", "apk-content", "apk-size", "default-tag", "foreign-api-receipt", "wrong-ui-payload", "legacy-wrong-auth-schema", "manifest", "selected-source", "new-source", "source-mode", "manifest-mode", "backup"]:
    with tempfile.TemporaryDirectory(prefix="customer-guard-", dir=OUT) as tmp:
        ns, current, calls, apk, active = fixture(Path(tmp))
        p = ns["P"]
        if kind in ["auth-source", "campaign-source", "caddy-source"]:
            name = {"auth-source": "apps/web/src/lib/api.ts", "campaign-source": "apps/api/src/services/campaign.service.ts", "caddy-source": "deploy/vps/Caddyfile"}[kind]; (ns["R"] / name).write_bytes(b"drift")
        if kind == "environment": ns["E"].write_bytes(b"drift")
        if kind == "receipt": Path(p["uiReceipt"]).write_bytes(b"drift")
        if kind in ["worker", "caddy"]: current[kind]["id"] = "foreign"
        if kind == "active-caddy": active["active"] = "unknown"
        if kind == "apk-content": apk.write_bytes(b"foreign APK content")
        if kind == "apk-size": p["baseline"]["apks"][str(apk)]["bytes"] += 1
        if kind == "default-tag": ns["image_id"] = lambda tag: "foreign"
        if kind in ["foreign-api-receipt", "wrong-ui-payload", "legacy-wrong-auth-schema"]:
            path = Path(p["authReceipt"] if kind == "legacy-wrong-auth-schema" else p["uiReceipt"]); data = json.loads(path.read_bytes())
            if kind == "foreign-api-receipt": data["unchangedApi"]["id"] = "foreign"
            if kind == "wrong-ui-payload": data["payloadSha256"] = "foreign"
            if kind == "legacy-wrong-auth-schema": data["api"] = data.pop("unchangedApi"); data["worker"] = data.pop("unchangedWorker")
            path.write_text(json.dumps(data)); p["receiptHashes"][str(path)] = ns["digest"](path.read_bytes())
        if kind == "manifest": ns["M"].write_bytes(b"drift")
        if kind == "selected-source": (ns["R"] / p["files"][0]["path"]).write_bytes(b"foreign")
        if kind == "new-source": (ns["R"] / p["files"][1]["path"]).write_bytes(b"foreign")
        if kind == "source-mode": os.chmod(ns["R"] / p["files"][0]["path"], 0o600)
        if kind == "manifest-mode": os.chmod(ns["M"], 0o644)
        if kind == "backup": (ns["D"] / "sources" / p["files"][0]["path"]).write_bytes(b"foreign")
        paths = [ns["M"], *[ns["R"] / row["path"] for row in p["files"]]]
        snap = [(path.read_bytes(), ns["file_metadata"](path)) for path in paths]
        ns["proof"] = lambda *args: calls.append(("proof", *args))
        try:
            if kind in ["foreign-api-receipt", "wrong-ui-payload", "legacy-wrong-auth-schema"]: ns["predecessor_guard"]()
            else: ns["restore"]({s: "candidate-image-" + s for s in ["api", "web"]}, True)
        except RuntimeError:
            check([(path.read_bytes(), ns["file_metadata"](path)) for path in paths] == snap and not calls)
        else: raise AssertionError("Guard accepted drift: " + kind)

for phase in ["before", "after"]:
    with tempfile.TemporaryDirectory(prefix="customer-guard-", dir=OUT) as tmp:
        ns, current, calls, apk, active = fixture(Path(tmp), phase)
        ns["proof"] = lambda *args: calls.append(("proof", *args))
        ns["restore"]({s: "candidate-image-" + s for s in ["api", "web"]}, phase == "after")
        ns["sources"]("before")
        check(not (ns["R"] / ns["P"]["files"][1]["path"]).exists())
        check(ns["M"].read_bytes() == ns["old_manifest"] and json.loads((ns["D"] / "result.json").read_bytes())["status"] == "rolled_back")
        check(current["worker"] == ns["P"]["baseline"]["containers"]["worker"] and current["caddy"] == ns["P"]["baseline"]["containers"]["caddy"])
        composed = [c for c in calls if isinstance(c[0], Path)]
        check(len(composed) == int(phase == "after") and all(c[-2:] == ("api", "web") and "--no-deps" in c and "worker" not in c and "caddy" not in c for c in composed))
        calls.clear(); ns["restore"]({}, True)
        check(not any(isinstance(c[0], Path) for c in calls))

with tempfile.TemporaryDirectory(prefix="customer-guard-", dir=OUT) as tmp:
    ns, current, calls, apk, active = fixture(Path(tmp))
    ns["proof"] = lambda *args: calls.append(("proof", *args))
    receipt = {"status": "deployed", "payloadSha256": ns["P"]["payloadSha256"], "api": current["api"], "web": current["web"]}
    ns["complete_guard"](receipt); ns["complete_guard"](receipt)
    check(not any(isinstance(c[0], Path) for c in calls))
    receipt["payloadSha256"] = "foreign"
    try: ns["complete_guard"](receipt)
    except RuntimeError: check(True)
    else: raise AssertionError("Foreign complete receipt accepted")

ns = {"hashlib": hashlib, "json": json, "os": os, "Path": Path, "subprocess": subprocess}
exec(compile(FUNCTIONS, "customer-bugs-proof-check", "exec"), ns)
base = BASELINE["containers"]
ns.update({"P": {"baseline": {"containers": base}, "priorWebSourceSha256": "old-web", "priorBuildContextSha256": "old-context", "webSourceSha256": "new-web", "apiSourceSha256": "new-api", "buildContextSha256": "new-context", "apiBeforeProofFiles": {"old.ts": "before"}, "apiAfterProofFiles": {"old.ts": "after"}, "workerProofFiles": {"worker.ts": "worker"}}, "WEB_LABEL": "new-web-label", "API_LABEL": "new-api-label", "CONTEXT_LABEL": "new-context-label"})
cases = [
    ("web", "before", base["web"]["image"], {"com.nexaflow.home-token.web-source": "old-web", "com.nexaflow.home-token.build-context": "old-context"}, True),
    ("web", "before", "foreign-image", {"com.nexaflow.home-token.web-source": "old-web", "com.nexaflow.home-token.build-context": "old-context"}, False),
    ("web", "before", base["web"]["image"], {"com.nexaflow.home-token.web-source": "wrong", "com.nexaflow.home-token.build-context": "old-context"}, False),
    ("web", "before", base["web"]["image"], {"com.nexaflow.home-token.web-source": "old-web", "com.nexaflow.home-token.build-context": "wrong"}, False),
    ("web", "after", "candidate", {"new-web-label": "new-web", "new-context-label": "new-context"}, True),
    ("web", "after", "candidate", {"new-web-label": "new-web", "new-context-label": "wrong"}, False),
    ("api", "after", "candidate", {"new-api-label": "new-api", "new-context-label": "new-context"}, True),
    ("api", "after", "candidate", {"new-api-label": "wrong", "new-context-label": "new-context"}, False),
    ("api", "before", base["api"]["image"], {}, True),
    ("worker", "before", base["worker"]["image"], {}, True),
    ("worker", "after", "candidate", {}, False),
]
for service, phase, image, labels, accepted in cases:
    calls = []
    def run(args):
        calls.append(args)
        return json.dumps(labels) if args[:3] == ["docker", "image", "inspect"] else ""
    ns["run"] = run
    try: ns["proof"](service, image, phase)
    except RuntimeError: check(not accepted)
    else:
        check(accepted)
        if service != "web":
            command = calls[-1]
            check(command[:3] == ["docker", "run", "--rm"] and "none" in command and "--read-only" in command and "--cap-drop" in command and "no-new-privileges:true" in command)

print(json.dumps({"status": "passed", "guardChecks": count, "scope": "Actual installer functions, local files, mocked Docker only; captured predecessor receipt schemas retained", "productionExecuted": False}))
