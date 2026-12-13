/** Accept a real telephone number, never a synthetic social-channel identity. */
export function normalizeSmsRecipient(raw: string): string | null {
  const value = (raw || "").trim();
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/[^0-9]/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return value.startsWith("+") ? `+${digits}` : digits;
}
