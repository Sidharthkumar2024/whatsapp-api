import { type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { telegramActor, assertTelegramActorCurrent, type TelegramActor, type TelegramScope } from "./telegramAccess.service";
export interface TelegramEditorAccess { allowed: boolean; scope?: TelegramScope; actor: TelegramActor | null; mode: "read" | "reply" }
/** Existing trusted system callers retain their existing account-only contract. */
export async function telegramEditorAccess(scope?: TelegramScope, mode: "read" | "reply" = "read"): Promise<TelegramEditorAccess> {
  if (!scope) return { allowed: true, actor: null, mode };
  try { return { allowed: true, scope, actor: await telegramActor(scope, mode), mode }; }
  catch (error) { if (error instanceof ApiError && error.statusCode === 403) return { allowed: false, scope, actor: null, mode }; throw error; }
}
export async function assertTelegramEditorCurrent(access: TelegramEditorAccess, db?: Prisma.TransactionClient) {
  if (access.actor && access.scope) await assertTelegramActorCurrent(access.scope, access.actor, access.mode, db);
}
export function assertTelegramEditorMutation(access: TelegramEditorAccess, inputs: Array<{ channel: string }>) {
  if (!access.allowed && inputs.some(input => input.channel === "TELEGRAM")) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your current account cannot change Telegram reply bindings.");
}
