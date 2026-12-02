import QRCode from "qrcode";
import { getServerEnv } from "@/lib/env";
import { signHmacSha256, verifyHmacTimingSafe } from "@/lib/security/crypto";

export interface GatePassQrPayload {
  passCode: string;
  flatId: string;
  validUntilEpoch: number;
  sig: string;
}

export function signGatePassPayload(input: {
  passCode: string;
  flatId: string;
  validUntil: Date;
}): GatePassQrPayload {
  const validUntilEpoch = Math.floor(input.validUntil.getTime() / 1000);
  const canonical = `${input.passCode}|${input.flatId}|${validUntilEpoch}`;
  const sig = signHmacSha256(canonical, getServerEnv().GATE_PASS_HMAC_SECRET);
  return {
    passCode: input.passCode,
    flatId: input.flatId,
    validUntilEpoch,
    sig,
  };
}

export function verifyGatePassQrString(qrString: string): {
  valid: boolean;
  payload?: GatePassQrPayload;
  reason?: string;
} {
  try {
    const parsed = JSON.parse(qrString) as Partial<GatePassQrPayload>;
    if (
      !parsed.passCode ||
      !parsed.flatId ||
      typeof parsed.validUntilEpoch !== "number" ||
      !parsed.sig
    ) {
      return { valid: false, reason: "MALFORMED_QR_PAYLOAD" };
    }

    const canonical = `${parsed.passCode}|${parsed.flatId}|${parsed.validUntilEpoch}`;
    const sigOk = verifyHmacTimingSafe(
      canonical,
      parsed.sig,
      getServerEnv().GATE_PASS_HMAC_SECRET
    );
    if (!sigOk) {
      return { valid: false, reason: "INVALID_HMAC_SIGNATURE" };
    }

    if (parsed.validUntilEpoch < Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: "PASS_EXPIRED" };
    }

    return {
      valid: true,
      payload: parsed as GatePassQrPayload,
    };
  } catch {
    return { valid: false, reason: "INVALID_QR_FORMAT" };
  }
}

export async function renderGatePassQrDataUrl(payload: GatePassQrPayload): Promise<string> {
  return QRCode.toDataURL(JSON.stringify(payload), {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 240,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
}
