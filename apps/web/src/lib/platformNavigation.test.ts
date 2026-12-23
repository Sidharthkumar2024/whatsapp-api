import { describe, expect, it } from "vitest";
import type { AuthUserPublic } from "@nexaflow/shared";
import { canEditPlatformOperations, canManagePlatformFeatureOverrides, canManagePlatformFinance, canRevealPlatformSecrets, canUsePlatformSupport, platformActorUiKey } from "./platformNavigation";

describe("Admin UI action groups follow existing server capabilities", () => {
  it.each([
    { role: "OWNER", operations: true, finance: true, support: true, reveal: true },
    { role: "OPERATIONS", operations: true, finance: false, support: true, reveal: false },
    { role: "FINANCE", operations: false, finance: true, support: false, reveal: false },
    { role: "SUPPORT", operations: false, finance: false, support: true, reveal: false },
    { role: "AUDITOR", operations: false, finance: false, support: false, reveal: false },
    { role: null, operations: true, finance: true, support: true, reveal: true },
    { role: undefined, operations: true, finance: true, support: true, reveal: true },
    { role: "UNKNOWN", operations: false, finance: false, support: false, reveal: false },
  ])("separates ordinary edits/finance/support/plaintext for $role", ({ role, operations, finance, support, reveal }) => {
    const value = role as AuthUserPublic["platformRole"];
    expect(canEditPlatformOperations(value)).toBe(operations);
    expect(canManagePlatformFinance(value)).toBe(finance);
    expect(canUsePlatformSupport(value)).toBe(support);
    expect(canRevealPlatformSecrets(value)).toBe(reveal);
    expect(canManagePlatformFeatureOverrides(value)).toBe(reveal);
  });
  it("keys editors by verified authorization while ignoring harmless permission ordering", () => {
    const actor = { id: "one", tenantId: "platform", role: "SUPER_ADMIN", platformRole: "OWNER" } as AuthUserPublic;
    expect(platformActorUiKey(actor, ["b", "a"])).toBe(platformActorUiKey(actor, ["a", "b"]));
    for (const changed of [{ ...actor, id: "two" }, { ...actor, platformRole: "AUDITOR" as const }, { ...actor, tenantId: "other" }]) expect(platformActorUiKey(changed, ["a", "b"])).not.toBe(platformActorUiKey(actor, ["a", "b"]));
    expect(platformActorUiKey(actor, [])).not.toBe(platformActorUiKey(actor, ["a"]));
    expect(platformActorUiKey({ ...actor, name: "Renamed" }, ["a"])).toBe(platformActorUiKey(actor, ["a"]));
  });
});
