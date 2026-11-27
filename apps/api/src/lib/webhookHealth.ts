// Health of one outbound webhook endpoint, from its delivery log: the latest
// attempt decides whether it is working now, the last 24 hours say whether
// it has been reliable. Every attempt (first try or retry) is one log row.

export type WebhookHealthStatus = "HEALTHY" | "DEGRADED" | "FAILING" | "NO_DELIVERIES";

export interface WebhookHealthInput {
  latest: { createdAt: Date; statusCode: number | null } | null;
  delivered24h: number;
  failed24h: number;
}

export interface WebhookHealth {
  status: WebhookHealthStatus;
  lastAttemptAt: string | null;
  lastStatusCode: number | null;
  delivered24h: number;
  failed24h: number;
}

export const isDelivered = (statusCode: number | null) => statusCode !== null && statusCode >= 200 && statusCode < 300;

export function webhookHealth({ latest, delivered24h, failed24h }: WebhookHealthInput): WebhookHealth {
  const status: WebhookHealthStatus = !latest
    ? "NO_DELIVERIES"
    : !isDelivered(latest.statusCode)
      ? "FAILING"
      : failed24h > 0
        ? "DEGRADED"
        : "HEALTHY";
  return {
    status,
    lastAttemptAt: latest ? latest.createdAt.toISOString() : null,
    lastStatusCode: latest?.statusCode ?? null,
    delivered24h,
    failed24h,
  };
}
