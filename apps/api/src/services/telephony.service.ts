import crypto from "node:crypto";
import {
  CallDirection,
  CallStatus,
  Prisma,
  SecretProvider,
  SecretScope,
  SecretStatus,
  VirtualNumberStatus,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { getApiUrl } from "./platformSettings.service";
import { normalizePhone } from "./virtualNumber.service";
import { toSafeCallLog } from "./calling.service";
import { entryNode, type CallNode } from "./callFlowGraphCore";

const TWILIO_API_BASE =
  process.env.TWILIO_VOICE_API_BASE_URL ?? "https://api.twilio.com/2010-04-01";

interface TwilioCredentials {
  accountSid: string;
  authToken: string;
}

function webhookSigningSecret() {
  const value =
    process.env.TELEPHONY_WEBHOOK_SIGNING_SECRET?.trim() ||
    process.env.TENANT_TOKEN_ENCRYPTION_KEY?.trim();
  if (value && value.length >= 16 && !value.startsWith("your_")) return value;
  if (process.env.NODE_ENV === "production") {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      500,
      "TELEPHONY_WEBHOOK_SIGNING_SECRET is required for live calling.",
    );
  }
  return "DEV-ONLY-TELEPHONY-WEBHOOK-SECRET-CHANGE-ME";
}

export function telephonyWebhookToken(kind: string, resourceId: string) {
  return crypto
    .createHmac("sha256", webhookSigningSecret())
    .update(`${kind}:${resourceId}`)
    .digest("base64url");
}

export function verifyTelephonyWebhookToken(
  kind: string,
  resourceId: string,
  supplied: string | undefined,
) {
  if (!supplied) return false;
  const expected = telephonyWebhookToken(kind, resourceId);
  const actualBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function xmlEscape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parseCredentials(raw: string): TwilioCredentials {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Twilio credential secret must contain valid JSON.",
    );
  }
  const row = parsed as Partial<TwilioCredentials>;
  if (!row.accountSid?.startsWith("AC") || !row.authToken?.trim()) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Twilio credentials require accountSid (AC…) and authToken.",
    );
  }
  return { accountSid: row.accountSid.trim(), authToken: row.authToken.trim() };
}

async function apiBase() {
  return (await getApiUrl()).replace(/\/+$/, "");
}

export async function twilioNumberSetupUrls(numberId: string) {
  const base = await apiBase();
  const inboundToken = telephonyWebhookToken("inbound", numberId);
  return {
    inboundVoiceUrl: `${base}/webhooks/calling/twilio/inbound/${numberId}?token=${encodeURIComponent(inboundToken)}`,
    method: "POST" as const,
    statusEvents: ["initiated", "ringing", "answered", "completed"],
  };
}

export async function configureTwilioNumber(args: {
  tenantId: string;
  userId: string;
  phoneNumber: string;
  label?: string;
  accountSid: string;
  authToken: string;
}) {
  const phoneNumber = normalizePhone(args.phoneNumber);
  const credentials = parseCredentials(
    JSON.stringify({ accountSid: args.accountSid, authToken: args.authToken }),
  );
  const result = await prisma.$transaction(
    async (tx) => {
      const existing = await tx.virtualNumber.findFirst({
        where: { tenantId: args.tenantId, phoneNumber },
        select: { id: true },
      });
      if (existing) {
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          `${phoneNumber} is already registered.`,
        );
      }
      const secret = await tx.secretVaultEntry.create({
        data: {
          scope: SecretScope.CUSTOMER,
          tenantId: args.tenantId,
          provider: SecretProvider.CUSTOM,
          label: `Twilio Voice ${phoneNumber}`,
          ciphertext: encryptToken(JSON.stringify(credentials)),
          last4: credentials.authToken.slice(-4),
          metadata: JSON.stringify({
            kind: "TWILIO_VOICE",
            accountSid: credentials.accountSid,
          }),
          status: SecretStatus.ACTIVE,
          createdByUserId: args.userId,
        },
      });
      const number = await tx.virtualNumber.create({
        data: {
          tenantId: args.tenantId,
          phoneNumber,
          label: args.label?.trim() || "Twilio voice",
          provider: "TWILIO",
          capabilities: ["voice"],
          secretId: secret.id,
          status: VirtualNumberStatus.ACTIVE,
          createdByUserId: args.userId,
        },
      });
      return { number, secretId: secret.id };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  return {
    id: result.number.id,
    phoneNumber: result.number.phoneNumber,
    label: result.number.label,
    provider: result.number.provider,
    capabilities: result.number.capabilities,
    status: result.number.status,
    hasCredential: true,
    setup: await twilioNumberSetupUrls(result.number.id),
  };
}

async function loadTwilioNumber(tenantId: string, numberId: string) {
  const number = await prisma.virtualNumber.findFirst({
    where: {
      id: numberId,
      tenantId,
      status: VirtualNumberStatus.ACTIVE,
    },
  });
  if (!number) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active virtual number not found.");
  }
  if (
    number.provider?.toUpperCase() !== "TWILIO" ||
    !number.capabilities.includes("voice") ||
    !number.secretId
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "This number is not configured for Twilio Voice.",
    );
  }
  const secret = await prisma.secretVaultEntry.findFirst({
    where: {
      id: number.secretId,
      tenantId,
      scope: SecretScope.CUSTOMER,
      status: SecretStatus.ACTIVE,
    },
    select: { ciphertext: true },
  });
  if (!secret) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Twilio credential is unavailable.");
  }
  return { number, credentials: parseCredentials(decryptToken(secret.ciphertext)) };
}

async function twilioRequest(args: {
  credentials: TwilioCredentials;
  path: string;
  method?: "GET" | "POST";
  form?: Record<string, string>;
}) {
  const response = await fetch(`${TWILIO_API_BASE}${args.path}`, {
    method: args.method ?? "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${args.credentials.accountSid}:${args.credentials.authToken}`).toString("base64")}`,
      ...(args.form
        ? { "content-type": "application/x-www-form-urlencoded" }
        : {}),
    },
    body: args.form ? new URLSearchParams(args.form).toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    payload = { message: text.slice(0, 500) };
  }
  if (!response.ok) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      response.status === 401 || response.status === 403 ? 401 : 502,
      typeof payload.message === "string"
        ? payload.message
        : `Twilio Voice request failed (${response.status}).`,
    );
  }
  return payload;
}

export function mapTwilioCallStatus(value: string | undefined): CallStatus {
  switch (value?.toLowerCase()) {
    case "queued":
    case "initiated":
      return CallStatus.QUEUED;
    case "ringing":
      return CallStatus.RINGING;
    case "in-progress":
    case "answered":
      return CallStatus.IN_PROGRESS;
    case "completed":
      return CallStatus.COMPLETED;
    case "busy":
      return CallStatus.BUSY;
    case "no-answer":
      return CallStatus.NO_ANSWER;
    case "canceled":
    case "cancelled":
      return CallStatus.CANCELLED;
    default:
      return CallStatus.FAILED;
  }
}

export async function placeTwilioCall(args: {
  tenantId: string;
  userId: string;
  numberId: string;
  toNumber: string;
  agentNumber: string;
  contactId?: string;
  idempotencyKey: string;
}) {
  const toNumber = normalizePhone(args.toNumber);
  const agentNumber = normalizePhone(args.agentNumber);
  const idempotencyKey = args.idempotencyKey.trim();
  if (idempotencyKey.length < 8) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A valid idempotency key is required.");
  }
  const existing = await prisma.callLog.findUnique({
    where: {
      tenantId_idempotencyKey: { tenantId: args.tenantId, idempotencyKey },
    },
  });
  if (existing) return toSafeCallLog(existing);

  const { number, credentials } = await loadTwilioNumber(
    args.tenantId,
    args.numberId,
  );
  const call = await prisma.callLog.create({
    data: {
      tenantId: args.tenantId,
      contactId: args.contactId ?? null,
      direction: CallDirection.OUTBOUND,
      status: CallStatus.QUEUED,
      fromNumber: number.phoneNumber,
      toNumber,
      provider: "TWILIO",
      idempotencyKey,
      startedAt: new Date(),
      createdByUserId: args.userId,
    },
  });
  const callbackToken = telephonyWebhookToken("status", call.id);
  const statusCallback = `${await apiBase()}/webhooks/calling/twilio/status/${call.id}?token=${encodeURIComponent(callbackToken)}`;
  const twiml = `<Response><Dial callerId="${xmlEscape(number.phoneNumber)}">${xmlEscape(toNumber)}</Dial></Response>`;
  try {
    // Click-to-call: Twilio rings the logged-in agent first; when answered,
    // TwiML bridges the customer. This avoids one-way robocalls.
    const payload = await twilioRequest({
      credentials,
      path: `/Accounts/${encodeURIComponent(credentials.accountSid)}/Calls.json`,
      form: {
        To: agentNumber,
        From: number.phoneNumber,
        Twiml: twiml,
        StatusCallback: statusCallback,
        StatusCallbackMethod: "POST",
        StatusCallbackEvent: "initiated ringing answered completed",
      },
    });
    const sid = typeof payload.sid === "string" ? payload.sid : null;
    if (!sid) throw new Error("Twilio accepted the request without a call SID.");
    const updated = await prisma.callLog.update({
      where: { id: call.id },
      data: {
        providerCallId: sid,
        status: mapTwilioCallStatus(
          typeof payload.status === "string" ? payload.status : "queued",
        ),
        providerError: null,
        lastProviderEventAt: new Date(),
      },
    });
    return toSafeCallLog(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Twilio call failed.";
    await prisma.callLog.update({
      where: { id: call.id },
      data: {
        status: CallStatus.FAILED,
        providerError: message,
        endedAt: new Date(),
        lastProviderEventAt: new Date(),
      },
    });
    throw error;
  }
}

export async function cancelTwilioCall(args: {
  tenantId: string;
  callLogId: string;
}) {
  const call = await prisma.callLog.findFirst({
    where: { id: args.callLogId, tenantId: args.tenantId },
  });
  if (!call || call.provider !== "TWILIO" || !call.providerCallId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Live Twilio call not found.");
  }
  const cancellable = new Set<CallStatus>([
    CallStatus.QUEUED,
    CallStatus.RINGING,
    CallStatus.IN_PROGRESS,
  ]);
  if (!cancellable.has(call.status)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This call can no longer be cancelled.");
  }
  const number = await prisma.virtualNumber.findFirst({
    where: { tenantId: args.tenantId, phoneNumber: call.fromNumber },
    select: { id: true },
  });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Calling number not found.");
  const loaded = await loadTwilioNumber(args.tenantId, number.id);
  await twilioRequest({
    credentials: loaded.credentials,
    path: `/Accounts/${encodeURIComponent(loaded.credentials.accountSid)}/Calls/${encodeURIComponent(call.providerCallId)}.json`,
    form: {
      Status:
        call.status === CallStatus.IN_PROGRESS ? "completed" : "canceled",
    },
  });
  return toSafeCallLog(
    await prisma.callLog.update({
      where: { id: call.id },
      data: {
        status: CallStatus.CANCELLED,
        endedAt: new Date(),
        lastProviderEventAt: new Date(),
      },
    }),
  );
}

export async function testTwilioNumber(tenantId: string, numberId: string) {
  const { credentials } = await loadTwilioNumber(tenantId, numberId);
  const payload = await twilioRequest({
    credentials,
    path: `/Accounts/${encodeURIComponent(credentials.accountSid)}.json`,
    method: "GET",
  });
  return {
    ok: true,
    accountSid: credentials.accountSid,
    accountStatus:
      typeof payload.status === "string" ? payload.status : "active",
  };
}

export async function applyTwilioStatusCallback(args: {
  callLogId: string;
  token: string | undefined;
  callSid?: string;
  callStatus?: string;
  callDuration?: string;
  recordingUrl?: string;
}) {
  if (!verifyTelephonyWebhookToken("status", args.callLogId, args.token)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 401, "Invalid telephony callback token.");
  }
  const call = await prisma.callLog.findUnique({ where: { id: args.callLogId } });
  if (!call) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Call not found.");
  if (call.providerCallId && args.callSid && call.providerCallId !== args.callSid) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Twilio call SID does not match.");
  }
  const status = mapTwilioCallStatus(args.callStatus);
  const terminalStatuses = new Set<CallStatus>([
    CallStatus.COMPLETED,
    CallStatus.FAILED,
    CallStatus.BUSY,
    CallStatus.NO_ANSWER,
    CallStatus.CANCELLED,
  ]);
  const terminal = terminalStatuses.has(status);
  const duration = Number(args.callDuration);
  return prisma.callLog.update({
    where: { id: call.id },
    data: {
      providerCallId: call.providerCallId ?? args.callSid ?? null,
      status,
      durationSeconds:
        Number.isFinite(duration) && duration >= 0
          ? Math.trunc(duration)
          : call.durationSeconds,
      recordingUrl: args.recordingUrl || call.recordingUrl,
      lastProviderEventAt: new Date(),
      endedAt: terminal ? new Date() : null,
    },
  });
}

function parseCallNodes(raw: string): CallNode[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CallNode[]) : [];
  } catch {
    return [];
  }
}

function nodeText(node: CallNode, key: string, fallback: string) {
  const value = node.config?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function renderIvrNode(args: {
  nodes: CallNode[];
  node: CallNode | null;
  actionBase: string;
  actionToken: string;
  depth?: number;
}): string {
  const depth = args.depth ?? 0;
  if (!args.node || depth > 10) return "<Say>We are unable to route your call.</Say><Hangup/>";
  const next = args.node.next
    ? args.nodes.find((node) => node.id === args.node!.next) ?? null
    : null;
  switch (args.node.type) {
    case "GREETING":
      return `<Say>${xmlEscape(nodeText(args.node, "text", "Thanks for calling."))}</Say>${renderIvrNode({ ...args, node: next, depth: depth + 1 })}`;
    case "MENU": {
      const action = `${args.actionBase}/${encodeURIComponent(args.node.id)}?token=${encodeURIComponent(args.actionToken)}`;
      return `<Gather input="dtmf" numDigits="1" action="${xmlEscape(action)}" method="POST"><Say>${xmlEscape(nodeText(args.node, "prompt", "Choose an option."))}</Say></Gather><Redirect method="POST">${xmlEscape(action)}</Redirect>`;
    }
    case "FORWARD": {
      const target = nodeText(args.node, "to", "");
      if (/^\+[1-9]\d{6,14}$/.test(target)) {
        return `<Dial>${xmlEscape(target)}</Dial>`;
      }
      return "<Say>No agent is available. Please leave a message after the tone.</Say><Record maxLength=\"120\"/><Hangup/>";
    }
    case "VOICEMAIL":
      return `<Say>${xmlEscape(nodeText(args.node, "prompt", "Leave a message after the tone."))}</Say><Record maxLength="120"/><Hangup/>`;
    case "ASSISTANT":
      return "<Say>The AI assistant is unavailable. Please leave a message after the tone.</Say><Record maxLength=\"120\"/><Hangup/>";
    case "HANGUP":
      return "<Hangup/>";
    default:
      return "<Say>We are unable to route your call.</Say><Hangup/>";
  }
}

export async function handleTwilioInbound(args: {
  numberId: string;
  token: string | undefined;
  callSid: string;
  from: string;
  to: string;
}) {
  if (!verifyTelephonyWebhookToken("inbound", args.numberId, args.token)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 401, "Invalid inbound-call token.");
  }
  const number = await prisma.virtualNumber.findFirst({
    where: {
      id: args.numberId,
      status: VirtualNumberStatus.ACTIVE,
      provider: { equals: "TWILIO", mode: "insensitive" },
    },
  });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Calling number not found.");
  const existing = await prisma.callLog.findUnique({
    where: { providerCallId: args.callSid },
  });
  const call = existing
    ? await prisma.callLog.update({
        where: { id: existing.id },
        data: { status: CallStatus.IN_PROGRESS, lastProviderEventAt: new Date() },
      })
    : await prisma.callLog.create({
        data: {
          tenantId: number.tenantId,
          direction: CallDirection.INBOUND,
          status: CallStatus.IN_PROGRESS,
          fromNumber: args.from,
          toNumber: args.to,
          provider: "TWILIO",
          providerCallId: args.callSid,
          startedAt: new Date(),
          lastProviderEventAt: new Date(),
        },
      });
  const flow = await prisma.callFlow.findFirst({
    where: { tenantId: number.tenantId, isActive: true },
    orderBy: { updatedAt: "desc" },
  });
  const nodes = flow ? parseCallNodes(flow.nodes) : [];
  const base = await apiBase();
  const token = telephonyWebhookToken("ivr", call.id);
  const actionBase = `${base}/webhooks/calling/twilio/ivr/${call.id}${flow ? `/${flow.id}` : ""}`;
  const body = flow
    ? renderIvrNode({ nodes, node: entryNode(nodes), actionBase, actionToken: token })
    : "<Say>Thanks for calling. No call flow is active.</Say><Hangup/>";
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
}

export async function handleTwilioIvr(args: {
  callLogId: string;
  flowId: string;
  nodeId: string;
  token: string | undefined;
  digit?: string;
}) {
  if (!verifyTelephonyWebhookToken("ivr", args.callLogId, args.token)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 401, "Invalid IVR callback token.");
  }
  const call = await prisma.callLog.findUnique({ where: { id: args.callLogId } });
  if (!call) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Call not found.");
  const flow = await prisma.callFlow.findFirst({
    where: { id: args.flowId, tenantId: call.tenantId, isActive: true },
  });
  if (!flow) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active call flow not found.");
  const nodes = parseCallNodes(flow.nodes);
  const menu = nodes.find((node) => node.id === args.nodeId) ?? null;
  const targetId = menu?.options?.find((option) => option.digit === args.digit)?.to;
  const target = targetId
    ? nodes.find((node) => node.id === targetId) ?? null
    : menu;
  const base = await apiBase();
  const token = telephonyWebhookToken("ivr", call.id);
  const actionBase = `${base}/webhooks/calling/twilio/ivr/${call.id}/${flow.id}`;
  const body = renderIvrNode({ nodes, node: target, actionBase, actionToken: token });
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
}
