interface ScopedCall { id: string; status: string; claimedByMe?: boolean }
const ownedOngoing = ["CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING", "CONNECTED"];

/** History is bounded; only an authorized, owned, ongoing direct read may retain audio. */
export async function retainSelectedCall<T extends ScopedCall>(rows: T[], selected: string | undefined, load: (id: string) => Promise<T>): Promise<T[]> {
  if (!selected || rows.some(call => call.id === selected)) return rows;
  try {
    const call = await load(selected);
    if (call.id === selected && call.claimedByMe === true && ownedOngoing.includes(call.status)) return [...rows, call];
  } catch { /* A missing, revoked, stale-account or unverified read must fail closed. */ }
  return rows;
}
