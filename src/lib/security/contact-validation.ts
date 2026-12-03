/**
 * Shared client-and-server validators for Ashiana CHS public forms.
 * Must stay free of Node built-ins so browser components can import it directly.
 */
export function normalizeIndianPhoneE164(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return /^(\d)\1{9}$/.test(digits) ? null : `+91${digits}`;
  }
  if (digits.length === 11 && /^0[6-9]\d{9}$/.test(digits)) {
    const local = digits.slice(1);
    return /^(\d)\1{9}$/.test(local) ? null : `+91${local}`;
  }
  if (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits)) {
    const local = digits.slice(2);
    return /^(\d)\1{9}$/.test(local) ? null : `+${digits}`;
  }
  if ((trimmed.startsWith("+91") || digits.startsWith("91")) && digits.length === 12) {
    return null;
  }
  if (trimmed.startsWith("+") && digits.length >= 10 && digits.length <= 15 && /^[1-9]/.test(digits)) {
    return /^(\d)\1+$/.test(digits) ? null : `+${digits}`;
  }
  return null;
}

export function isValidPublicEmail(input: string): boolean {
  const trimmed = input.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 160 || /\s/.test(trimmed)) return false;
  const parts = trimmed.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || !domain || local.length > 64 || domain.length > 253) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return false;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain)) return false;
  const tld = domain.split(".").pop() || "";
  return /^[a-z]{2,24}$/i.test(tld);
}
