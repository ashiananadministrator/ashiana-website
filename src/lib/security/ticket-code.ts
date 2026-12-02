import crypto from "node:crypto";

export function generateTicketCode(prefix: "ASH" | "HLP" | "GP" | "BILL"): string {
  const year = new Date().getFullYear();
  const suffix = String(crypto.randomInt(1000, 9999));
  return `${prefix}-${year}-${suffix}`;
}
