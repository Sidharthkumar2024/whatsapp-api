#!/usr/bin/env python3
"""Inspection only: resolve credentials inside the API container; return safe metadata."""
import json
import os
from pathlib import Path
import subprocess
import sys

TARGET_IP = "129.121.186.160"
RELEASE = Path("/opt/nexaflow/releases/76891c3cf2359679c8bb612d543284f7507f9c25")
CURRENT = Path("/opt/nexaflow/current")
CONTAINER = "nexaflow-api-1"
PREFIX = "META_SUBSCRIPTIONS_SAFE_METADATA "
SOURCES = {"missing", "platform_encrypted", "platform_setting", "META_APP_SECRET", "META_WEBHOOK_VERIFY_TOKEN", "WHATSAPP_WEBHOOK_TOKEN", "IG_VERIFY_TOKEN", "FB_VERIFY_TOKEN"}
ERRORS = {"NONE", "NOT_INSPECTED", "HELPER_SOURCE_DRIFT", "RUNTIME_MISMATCH", "APP_ID_MISMATCH", "API_ORIGIN_MISMATCH", "APP_SECRET_MISSING", "GRAPH_GET_FAILED", "GRAPH_RESPONSE_INVALID", "INSPECTION_FAILED"}


def metadata_template():
    subscription = lambda fields: {"listed": False, "unambiguous": True, "active": False, "callbackMatchesExpected": False, "fields": {name: False for name in fields}}
    return {"success": False, "apiRuntimeModeMatchesExpected": False, "appIdMatchesExpected": False, "apiOriginMatchesExpected": False,
            "appSecret": {"configured": False, "source": "missing"},
            "verifyTokens": {name: {"configured": False, "source": "missing"} for name in ("whatsapp", "instagram", "facebook")},
            "callbackQueryLogging": {name: False for name in ("whatsapp", "instagram", "facebook")},
            "providerReadSucceeded": False, "providerResponseComplete": False,
            "subscriptions": {
                "whatsapp_business_account": subscription(("messages", "message_template_status_update", "account_update")),
                "instagram": subscription(("messages", "comments")), "page": subscription(("messages", "feed"))},
            "errorCode": "NOT_INSPECTED"}


def validate_metadata(value, template=None, key=""):
    template = metadata_template() if template is None else template
    if isinstance(template, dict):
        if not isinstance(value, dict) or set(value) != set(template):
            raise ValueError("Unexpected metadata shape")
        for name, child in template.items():
            validate_metadata(value[name], child, name)
    elif isinstance(template, bool):
        if type(value) is not bool:
            raise ValueError("Metadata must contain booleans")
    elif key == "source":
        if value not in SOURCES:
            raise ValueError("Unexpected source label")
    elif key != "errorCode" or value not in ERRORS:
        raise ValueError("Unexpected diagnostic code")


JAVASCRIPT = r'''
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const metadata = __TEMPLATE__;
const targets = {
  whatsapp_business_account: "https://api.nexadly.com/webhooks/whatsapp",
  instagram: "https://api.nexadly.com/api/v1/instagram/webhook",
  page: "https://api.nexadly.com/api/v1/facebook/webhook",
};
class SafeFailure extends Error { constructor(code) { super(); this.code = code; } }
const fail = code => { throw new SafeFailure(code); };
let prisma;
async function boundedJson(response) {
  if (!response.ok || !response.body) { await response.body?.cancel(); fail("GRAPH_GET_FAILED"); }
  const reader = response.body.getReader(), chunks = []; let bytes = 0;
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      bytes += chunk.value.byteLength;
      if (bytes > 1_048_576) { await reader.cancel(); fail("GRAPH_RESPONSE_INVALID"); }
      chunks.push(chunk.value); chunk = await reader.read();
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { fail("GRAPH_RESPONSE_INVALID"); }
  } finally { reader.releaseLock(); }
}
function inspectSubscriptions(body) {
  if (!body || body.error || !Array.isArray(body.data) || body.data.length > 100) fail("GRAPH_RESPONSE_INVALID");
  metadata.providerReadSucceeded = true;
  metadata.providerResponseComplete = !body.paging?.next;
  for (const [object, expected] of Object.entries(targets)) {
    const rows = body.data.filter(row => row?.object === object), result = metadata.subscriptions[object];
    result.listed = rows.length > 0; result.unambiguous = rows.length <= 1;
    if (rows.length !== 1) continue;
    const row = rows[0]; result.active = row.active === true;
    try {
      const url = new URL(row.callback_url);
      result.callbackMatchesExpected = !url.username && !url.password && !url.search && !url.hash && url.href.replace(/\/+$/, "") === expected;
    } catch { /* Do not echo an unknown callback URL. */ }
    if (!Array.isArray(row.fields) || row.fields.length > 1000) fail("GRAPH_RESPONSE_INVALID");
    const fields = new Set(row.fields.map(field => typeof field === "string" ? field : field?.name));
    for (const name of Object.keys(result.fields)) result.fields[name] = fields.has(name);
  }
}
try {
  for (const [path, expected] of Object.entries({
    "apps/api/src/services/platformSettings.service.ts": "dc208b1689cab2f37a09d752c2d80fa6b4b173d78ebdaf98952eb8c146552c7c",
    "apps/api/src/lib/tokenCrypto.ts": "760c62f2f65ce117b1fb96ae8cdc27d0bc48455ed9b71288b7b22618df45f898",
    "apps/api/src/lib/metaGraph.ts": "9244413952baabf83be3ef8fbb67073cd3618c3f129885c240d3ae6263f208c2",
  })) if (createHash("sha256").update(readFileSync(path)).digest("hex") !== expected) fail("HELPER_SOURCE_DRIFT");
  metadata.apiRuntimeModeMatchesExpected = process.env.APP_MODE === "api";
  if (!metadata.apiRuntimeModeMatchesExpected) fail("RUNTIME_MISMATCH");
  const settings = await import("./apps/api/src/services/platformSettings.service.ts");
  const database = await import("@nexaflow/db"); prisma = database.prisma;
  const logger = await import("./apps/api/src/lib/logger.ts");
  const graph = await import("./apps/api/src/lib/metaGraph.ts");
  const view = await settings.getPlatformSettingsView();
  const credentials = await settings.getMetaAppCredentials();
  const shared = await settings.getMetaWebhookVerifyToken();
  metadata.appIdMatchesExpected = credentials.appId === "1881606356200723";
  if (!metadata.appIdMatchesExpected) fail("APP_ID_MISMATCH");
  const api = new URL(await settings.getApiUrl());
  metadata.apiOriginMatchesExpected = api.href === "https://api.nexadly.com/";
  if (!metadata.apiOriginMatchesExpected) fail("API_ORIGIN_MISMATCH");
  const configured = value => settings.isConfiguredMetaCredential(value ?? null);
  metadata.appSecret = { configured: configured(credentials.appSecret), source: !configured(credentials.appSecret) ? "missing" : view.hasMetaAppSecret ? "platform_encrypted" : "META_APP_SECRET" };
  const sharedSource = !configured(shared) ? "missing" : view.hasMetaWebhookVerifyToken ? "platform_setting" : process.env.META_WEBHOOK_VERIFY_TOKEN ? "META_WEBHOOK_VERIFY_TOKEN" : "WHATSAPP_WEBHOOK_TOKEN";
  metadata.verifyTokens.whatsapp = { configured: configured(shared), source: sharedSource };
  for (const [name, environment] of [["instagram", "IG_VERIFY_TOKEN"], ["facebook", "FB_VERIFY_TOKEN"]]) {
    const token = process.env[environment] || shared;
    metadata.verifyTokens[name] = { configured: configured(token), source: !configured(token) ? "missing" : process.env[environment] ? environment : sharedSource };
  }
  for (const [name, path] of [["whatsapp", "/webhooks/whatsapp"], ["instagram", "/api/v1/instagram/webhook"], ["facebook", "/api/v1/facebook/webhook"]]) {
    metadata.callbackQueryLogging[name] = logger.requestLogUrl(path + "?hub.verify_token=NON_SECRET_PROBE") === path;
  }
  if (!metadata.appSecret.configured) fail("APP_SECRET_MISSING");
  const graphBase = new URL(graph.META_GRAPH_BASE);
  if (graphBase.origin !== "https://graph.facebook.com" || !/^\/v\d+\.\d+$/.test(graphBase.pathname) || graphBase.search || graphBase.hash || graphBase.username || graphBase.password) fail("RUNTIME_MISMATCH");
  // Exactly one read-only request. No callbacks/challenges, subscriptions POST,
  // OAuth grant, customer assets or secret-bearing query strings are requested.
  const response = await fetch(`${graphBase.href}/${credentials.appId}/subscriptions`, {
    method: "GET", headers: { Authorization: `Bearer ${credentials.appId}|${credentials.appSecret}`, Accept: "application/json" },
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  inspectSubscriptions(await boundedJson(response));
  metadata.success = true; metadata.errorCode = "NONE";
} catch (error) {
  metadata.errorCode = error instanceof SafeFailure ? error.code : "INSPECTION_FAILED";
} finally {
  await prisma?.$disconnect().catch(() => undefined);
}
process.stdout.write("META_SUBSCRIPTIONS_SAFE_METADATA " + JSON.stringify(metadata) + "\n");
process.exitCode = metadata.success ? 0 : 1;
'''.replace("__TEMPLATE__", json.dumps(metadata_template(), separators=(",", ":")))


def main():
    if len(sys.argv) != 1:
        raise ValueError("Inspection accepts no arguments")
    if os.geteuid() != 0 or TARGET_IP not in subprocess.check_output(["hostname", "-I"], text=True).split():
        raise ValueError("Wrong authenticated server")
    if CURRENT.resolve(strict=True) != RELEASE or not RELEASE.is_dir():
        raise ValueError("Current release changed")
    state = subprocess.run(["docker", "inspect", CONTAINER, "--format", "{{.State.Status}}"], capture_output=True, text=True, timeout=10)
    if state.returncode or state.stdout.strip() != "running":
        raise ValueError("API is not confirmed running")
    result = subprocess.run(["docker", "exec", "-i", "--workdir", "/app", CONTAINER, "node", "--import", "tsx", "--input-type=module"],
                            input=JAVASCRIPT, capture_output=True, text=True, timeout=45)
    # Never forward helper/database/provider stderr or arbitrary child stdout.
    lines = [line[len(PREFIX):] for line in result.stdout.splitlines() if line.startswith(PREFIX)]
    if len(lines) != 1:
        raise ValueError("Safe metadata marker missing")
    metadata = json.loads(lines[0]); validate_metadata(metadata)
    print(json.dumps(metadata, indent=2))
    return 0 if result.returncode == 0 and metadata["success"] else 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        print('{"success":false,"errorCode":"INSPECTOR_FAILED"}')
        raise SystemExit(1)
