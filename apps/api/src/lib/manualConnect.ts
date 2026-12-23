import { ApiError, ErrorCodes } from "@nexaflow/shared";

/**
 * Accounts are connected by signing in with the provider, never by typing an
 * access token (ADR-122). Accounts saved before keep working, and removing a
 * saved token stays possible. An operator can reopen typed credentials for a
 * recovery with MANUAL_CREDENTIAL_CONNECT_ENABLED=true.
 */
export function assertManualConnectAllowed(provider: "Meta" | "Google" = "Meta"): void {
  if (process.env.MANUAL_CREDENTIAL_CONNECT_ENABLED?.trim().toLowerCase() === "true") return;
  throw new ApiError(ErrorCodes.FORBIDDEN, 403, `Use Connect now and sign in with ${provider}. Typed access tokens and account IDs are not accepted.`);
}
