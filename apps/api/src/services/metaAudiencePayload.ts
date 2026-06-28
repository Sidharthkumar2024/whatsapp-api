// =====================================================================
// Meta Custom Audience /users payload shape (dependency-free + tested).
// Meta's customer-file schema: rows of [phone_hash] under schema ["PHONE"].
// This MUST be sent in the POST body — a batch of up to 10k SHA-256 hashes
// (~64 chars each) would exceed the URL length limit as a query param.
// =====================================================================

export function audienceUsersBody(hashes: string[]): { payload: string } {
  return {
    payload: JSON.stringify({
      schema: ["PHONE"],
      data: hashes.map((h) => [h]),
    }),
  };
}
