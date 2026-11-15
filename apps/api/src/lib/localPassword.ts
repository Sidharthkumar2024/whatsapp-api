const FEDERATED_PASSWORD_PREFIX = "federated-only:";

export const federatedPasswordHash = (randomHash: string): string => FEDERATED_PASSWORD_PREFIX + randomHash;
export const hasLocalPassword = (hash: string): boolean => !hash.startsWith(FEDERATED_PASSWORD_PREFIX);
