import crypto from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { META_GRAPH_BASE as GRAPH_BASE } from "../lib/metaGraph";
import { buildFlowJson } from "./whatsappFlowJson";
import type { FormPublic } from "./whatsappForm.service";

// =====================================================================
// Meta WhatsApp Flows API — create a Flow, upload its Flow JSON, and publish it.
// Activates once a tenant has a WABA id + access token configured; until then
// syncFormToMeta returns { skipped: "not_configured" } so publishing still works
// locally. Network calls use global fetch (Node 18+).
// =====================================================================

export interface FlowsConfig {
  wabaId: string;
  accessToken: string;
}

/** Resolve the tenant's WABA flows credentials, or null if not configured. */
export async function getFlowsConfig(tenantId: string): Promise<FlowsConfig | null> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant?.wabaId || !tenant?.wabaAccessToken) return null;
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) return null;
  return { wabaId: tenant.wabaId, accessToken };
}

function authHeaders(cfg: FlowsConfig) {
  return { Authorization: `Bearer ${cfg.accessToken}` };
}

/** Create an empty Flow under the WABA; returns the new flow id. Meta wants every name to be different. */
export async function createFlow(cfg: FlowsConfig, name: string): Promise<string> {
  const res = await fetch(`${GRAPH_BASE}/${cfg.wabaId}/flows`, {
    method: "POST",
    headers: { ...authHeaders(cfg), "Content-Type": "application/json" },
    body: JSON.stringify({ name: `${name.slice(0, 180).trimEnd()} · ${crypto.randomBytes(3).toString("hex")}`, categories: ["OTHER"] }),
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !json.id) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Meta createFlow failed: ${json.error?.message ?? res.status}`);
  }
  return json.id;
}

/** Upload Flow JSON as the flow's asset; throws on validation errors. */
export async function uploadFlowJson(
  cfg: FlowsConfig,
  flowId: string,
  flowJson: unknown,
): Promise<void> {
  // FormData/Blob are Node 18+ globals (undici), but the lib types disagree on
  // Blob options / append arity — cast to the runtime-correct shapes.
  const BlobCtor = Blob as unknown as { new (parts: unknown[], opts?: { type?: string }): unknown };
  const blob = new BlobCtor([JSON.stringify(flowJson)], { type: "application/json" });
  const realForm = new FormData();
  const form = realForm as unknown as {
    append(name: string, value: unknown, fileName?: string): void;
  };
  form.append("name", "flow.json");
  form.append("asset_type", "FLOW_JSON");
  form.append("file", blob, "flow.json");
  const res = await fetch(`${GRAPH_BASE}/${flowId}/assets`, {
    method: "POST",
    headers: authHeaders(cfg),
    body: realForm as unknown as RequestInit["body"],
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    validation_errors?: Array<{ message?: string }>;
    error?: { message?: string };
  };
  if (!res.ok || json.error) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Meta asset upload failed: ${json.error?.message ?? res.status}`);
  }
  if (json.validation_errors && json.validation_errors.length > 0) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Flow JSON rejected: ${json.validation_errors.map((v) => v.message).join("; ")}`,
    );
  }
}

export class MetaFormPublicationUnconfirmed extends ApiError {
  constructor(readonly flowId: string) {
    super(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta did not confirm publication. Check this form in WhatsApp Manager before trying another publish.");
  }
}

/** Publish a flow so it can be sent to users. */
export async function publishFlow(cfg: FlowsConfig, flowId: string): Promise<void> {
  const res = await fetch(`${GRAPH_BASE}/${flowId}/publish`, {
    method: "POST",
    headers: authHeaders(cfg),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res || res.status === 408 || res.status >= 500) {
    throw new MetaFormPublicationUnconfirmed(flowId);
  }
  const result = (await res.json().catch(() => null)) as { success?: boolean; error?: { message?: string } } | null;
  if (res.ok && result?.success === true && !result.error) return;
  if (res.ok && result?.success !== false && !result?.error) {
    throw new MetaFormPublicationUnconfirmed(flowId);
  }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Meta publish failed: ${result?.error?.message ?? res.status}`);
}

/** Remove a draft Meta did not publish, so failed tries don't pile up there. */
async function discardDraft(cfg: FlowsConfig, flowId: string): Promise<void> {
  await fetch(`${GRAPH_BASE}/${flowId}`, {
    method: "DELETE", headers: authHeaders(cfg), signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}

export type SyncResult = { skipped: "not_configured" } | { metaFlowId: string };

/**
 * Push a form to a new Meta Flow: create, upload its JSON, then publish.
 * Returns { skipped } when WABA isn't configured so local publish can proceed.
 */
export async function syncFormToMeta(
  tenantId: string,
  form: Pick<FormPublic, "name" | "description" | "questions" | "screens">,
): Promise<SyncResult> {
  const cfg = await getFlowsConfig(tenantId);
  if (!cfg) return { skipped: "not_configured" };

  const flowId = await createFlow(cfg, form.name);
  try {
    await uploadFlowJson(cfg, flowId, buildFlowJson(form));
    await publishFlow(cfg, flowId);
  } catch (error) {
    // An unconfirmed publish may have worked, so that form must stay.
    if (!(error instanceof MetaFormPublicationUnconfirmed)) await discardDraft(cfg, flowId);
    throw error;
  }
  return { metaFlowId: flowId };
}
