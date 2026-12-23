export class EmailAcceptanceError extends Error {
  constructor(public readonly outcome: "REJECTED" | "UNKNOWN") { super(outcome === "REJECTED" ? "The mail transport rejected this recipient." : "The mail transport did not confirm acceptance."); }
}
export function assertSmtpAcceptance(info: unknown, recipient: string): void {
  const result = info && typeof info === "object" ? info as { accepted?: unknown; rejected?: unknown } : {};
  const address = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase() : value && typeof value === "object" && "address" in value && typeof value.address === "string" ? value.address.trim().toLowerCase() : "";
  const target = recipient.trim().toLowerCase();
  if (Array.isArray(result.rejected) && result.rejected.some(value => address(value) === target)) throw new EmailAcceptanceError("REJECTED");
  if (!Array.isArray(result.accepted) || !result.accepted.some(value => address(value) === target)) throw new EmailAcceptanceError("UNKNOWN");
}
