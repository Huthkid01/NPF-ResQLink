/**
 * Normalizes a Nigerian mobile number to E.164 (+234XXXXXXXXXX).
 * Accepts 080…, 234…, and +234… forms. Returns null when the number
 * is not a 10-digit national mobile number starting with 7, 8, or 9.
 */
export function normalizeNigerianPhone(input: string): string | null {
  const compact = input.replace(/[\s()-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return null;

  let national = compact.startsWith("+") ? compact.slice(1) : compact;
  if (national.startsWith("234")) national = national.slice(3);
  else if (national.startsWith("0")) national = national.slice(1);

  if (!/^[789]\d{9}$/.test(national)) return null;
  return `+234${national}`;
}

export function maskPhone(phone: string): string {
  if (phone.length < 7) return "hidden";
  return `${phone.slice(0, 4)}••••${phone.slice(-3)}`;
}
