const VERIFIED_META_BUSINESS_ID = /^meta-direct:v1:(\d+)$/;

// A plain ID from the old signup path does not prove that Meta verified the
// owner and phone. Keep the verified marker on the connection until it is replaced.
export function parseVerifiedMetaBusinessId(value: string | null | undefined): string | null {
  return value?.match(VERIFIED_META_BUSINESS_ID)?.[1] ?? null;
}

export function stampVerifiedMetaBusinessId(businessId: string): string {
  return `meta-direct:v1:${businessId}`;
}
