import { describe, expect, it } from "vitest";
import { MessageStatus } from "@nexaflow/shared";
import { isConfirmedUnreachableRecipient, metaFailureReason, resolveDeliveryStatus } from "./whatsappDeliveryStatus.service";

describe("resolveDeliveryStatus", () => {
  it("never regresses an out-of-order read receipt", () => {
    expect(resolveDeliveryStatus(MessageStatus.READ, MessageStatus.SENT)).toBe(MessageStatus.READ);
    expect(resolveDeliveryStatus(MessageStatus.READ, MessageStatus.DELIVERED)).toBe(MessageStatus.READ);
  });

  it("advances sent to delivered and read", () => {
    expect(resolveDeliveryStatus(MessageStatus.SENT, MessageStatus.DELIVERED)).toBe(MessageStatus.DELIVERED);
    expect(resolveDeliveryStatus(MessageStatus.DELIVERED, MessageStatus.READ)).toBe(MessageStatus.READ);
  });

  it("accepts final failure only before confirmed delivery", () => {
    expect(resolveDeliveryStatus(MessageStatus.SENT, MessageStatus.FAILED)).toBe(MessageStatus.FAILED);
    expect(resolveDeliveryStatus(MessageStatus.DELIVERED, MessageStatus.FAILED)).toBe(MessageStatus.DELIVERED);
  });
});

describe("metaFailureReason", () => {
  it("prefers Meta error details and includes the code", () => {
    expect(metaFailureReason([{ code: 131026, title: "Undeliverable", error_data: { details: "Recipient is not reachable" } }]))
      .toBe("Meta 131026: Recipient is not reachable");
  });

  it("suppresses only Meta-confirmed undeliverable recipients", () => {
    expect(isConfirmedUnreachableRecipient([{ code: 131026 }])).toBe(true);
    expect(isConfirmedUnreachableRecipient([{ code: 130429 }])).toBe(false);
    expect(isConfirmedUnreachableRecipient(undefined)).toBe(false);
  });
});
