"""Build one source-only local candidate from frozen task patches and live predecessor metadata."""
import argparse
import ast
import base64
import difflib
import gzip
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
BASE = "76891c3cf2359679c8bb612d543284f7507f9c25"
sha = lambda value: hashlib.sha256(value).hexdigest()
canonical = lambda value: json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def main(candidate=False):
    baseline = json.loads((OUT / "production-baseline.json").read_bytes())
    require(baseline["release"] == "/opt/nexaflow/releases/" + BASE and not baseline["sourceDrift"], "Clean verified production source baseline required")
    scope = json.loads((OUT / "runtime-scope.json").read_bytes())
    require(len(scope) == 17 and len({row["path"] for row in scope}) == 17, "Exactly17 selected runtime files required")
    files, diff = [], ""
    dependencies = {name: row["sha256"] for name, row in baseline["manifest"]["files"].items()}
    for row in sorted(scope, key=lambda item: item["path"]):
        name = row["path"]
        require(name.startswith(("apps/api/", "apps/web/")) and not re.search(r"(?:^|/)(?:e2e|outputs|node_modules)/|\.test\.", name), "Runtime-only scope required")
        before = (ROOT / row["beforeSnapshot"]).read_bytes() if row["beforeSha256"] is not None else b""
        content = (ROOT / name).read_bytes()
        require((sha(before) if row["beforeSha256"] is not None else None) == row["beforeSha256"], "Task preimage changed: " + name)
        require(sha(content) == row["afterSha256"], "Frozen task source changed: " + name)
        require(dependencies.pop(name, None) == row["beforeSha256"], "Task preimage differs from actual production manifest: " + name)
        files.append({"path": name, "before": row["beforeSha256"], "after": row["afterSha256"], "content": content.decode()})
        diff += "".join(difflib.unified_diff(before.decode().splitlines(True), content.decode().splitlines(True), fromfile="a/" + name if row["beforeSha256"] else "/dev/null", tofile="b/" + name))
    (OUT / "runtime.patch").write_text(diff)
    direct = []
    context = {**dependencies, **{row["path"]: row["after"] for row in files}}
    for row in files:
        for ref in re.findall(r'(?:from\s*|import\s*\(\s*)["\x27](\.[^"\x27]+)["\x27]', row["content"]):
            target = (ROOT / row["path"]).parent / ref
            resolved = next((p.resolve() for p in [target, Path(str(target) + ".ts"), Path(str(target) + ".tsx"), target / "index.ts", target / "index.tsx"] if p.is_file()), None)
            require(resolved is not None, "Unresolved selected-source import")
            name = resolved.relative_to(ROOT.resolve()).as_posix()
            require(name in context and sha(resolved.read_bytes()) == context[name], "Selected direct import differs from frozen release source: " + name)
            direct.append(name)
    template = (OUT / "installer.pyfrag").read_bytes()
    ast.parse("P = {}\n" + template.decode())
    expected = {"runtimeFiles": [{k: v for k, v in row.items() if k != "content"} for row in files], "runtimePatchSha256": sha(diff.encode()), "installerTemplateSha256": sha(template), "builderSha256": sha(Path(__file__).read_bytes()), "guardChecksSha256": sha((OUT / "check-installer-guards.py").read_bytes())}
    proposal = {"status": "pending", "rootReview": "pending", **expected}
    if candidate:
        (OUT / "approval-proposal.json").write_text(json.dumps(proposal, indent=2) + "\n")
        review_path = OUT / "approval-proposal.json"
    else:
        review_path = OUT / "runtime-review.json"
        review = json.loads(review_path.read_bytes())
        require(review.get("status") == "approved" and review.get("rootReview") == "approved", "Explicit root approval required")
        require(all(review.get(key) == value for key, value in expected.items()), "Runtime/installer inputs changed after root review")
    review_raw = review_path.read_bytes()
    review = json.loads(review_raw)
    ui_path = "/root/nexaflow-migration/home-whatsapp-token-20261210/result.json"
    ui = baseline["receipts"][ui_path]["data"]
    prior = json.loads((ROOT / "outputs/campaign-dispatch-deploy-2026-12-10/payload-review.json").read_bytes())
    api_before = dict(prior["beforeRuntimeProofFiles"]["api"])
    for row in files:
        if row["path"].startswith("apps/api/"):
            api_before[row["path"]] = row["before"]
    require(all(context.get(name) == expected or any(row["path"] == name and row["before"] == expected for row in files) for name, expected in api_before.items()), "Prior API provenance differs from production")
    api_after = {**api_before, **{row["path"]: row["after"] for row in files if row["path"].startswith("apps/api/")}}
    payload = {"base": BASE, "rootReview": review["rootReview"], "reviewSha256": sha(review_raw), "files": files, "dependencies": dict(sorted(dependencies.items())), "manifestBeforeSha256": baseline["sourceManifestSha256"], "androidPublication": baseline["manifest"]["androidPreview027Publication"], "baseline": {key: baseline[key] for key in ["containers", "contracts", "environmentSha256", "localTags", "activeCaddyConfigSha256", "apks"]}, "receiptHashes": {name: row["sha256"] for name, row in baseline["receipts"].items()}, "uiReceipt": ui_path, "authReceipt": "/root/nexaflow-migration/auth-session-refresh-20261210/result.json", "combinedReceipt": "/root/nexaflow-migration/admin-inbox-feedback-20261210/result.json", "apkReceipt": "/root/nexaflow-migration/android-preview-027-20261211/recovery-result.json", "priorPayloadSha256": ui["payloadSha256"], "priorReviewSha256": ui["reviewSha256"], "priorWebSourceSha256": ui["webSourceSha256"], "priorBuildContextSha256": ui["buildContextSha256"], "apiBeforeProofFiles": api_before, "apiAfterProofFiles": api_after, "workerProofFiles": prior["beforeRuntimeProofFiles"]["worker"], "buildContextSha256": sha(canonical(context))}
    for family in ["api", "web"]:
        payload[family + "SourceSha256"] = sha(canonical({row["path"]: row["after"] for row in files if row["path"].startswith("apps/" + family + "/")}))
    payload["payloadSha256"] = sha(canonical(payload))
    packed = base64.b64encode(gzip.compress(canonical(payload), mtime=0)).decode()
    installer = "#!/usr/bin/env python3\n# Local guarded candidate; no production execution was performed.\nimport base64,gzip,json\nP=json.loads(gzip.decompress(base64.b64decode(" + repr(packed) + ")))\n" + template.decode()
    compile(installer, "deploy-customer-bugs.py", "exec")
    (OUT / "deploy-customer-bugs.py").write_text(installer)
    report = {key: value for key, value in payload.items() if key not in ["files", "dependencies"]}
    report.update({"status": "candidate_pending_root_review" if candidate else "approved_for_guarded_execution", "installerSha256": sha(installer.encode()), "installerBytes": len(installer.encode()), "runtimeCount": len(files), "newFiles": sum(row["before"] is None for row in files), "files": expected["runtimeFiles"], "dependencies": len(dependencies), "directImportsVerified": len(direct), "runtimeReviewFile": review_path.name, "buildServices": ["api", "web"], "preservedServices": ["worker", "caddy"], "schemaChanges": False, "environmentChanges": False, "productionPreflightExecuted": False, "unselectedLocalSourceCopied": False})
    (OUT / "deployment-package.json").write_text(json.dumps(report, indent=2) + "\n")
    (OUT / "frozen-manifest.json").write_text(json.dumps({"status": report["status"], **expected, "payloadSha256": payload["payloadSha256"], "installerSha256": report["installerSha256"], "buildContextSha256": payload["buildContextSha256"]}, indent=2) + "\n")
    print(json.dumps({key: report[key] for key in ["status", "payloadSha256", "installerSha256", "installerBytes", "runtimeCount", "newFiles", "dependencies", "directImportsVerified"]}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", action="store_true")
    main(parser.parse_args().candidate)
