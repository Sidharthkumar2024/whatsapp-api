export function inboxDefaultNumberKey(userId: string, tenantId: string) {
  return `nx-inbox-default-number:${tenantId}:${userId}`;
}
