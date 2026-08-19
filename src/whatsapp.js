import { createHmac, timingSafeEqual } from "node:crypto";

export class WhatsAppClient {
  constructor(config) {
    this.config = config;
  }

  async send(message) {
    if (this.config.dryRun) {
      console.log("[DRY_RUN] WhatsApp message:");
      console.log(JSON.stringify(message, null, 2));
      return { dryRun: true, message };
    }

    const url = `https://graph.facebook.com/${this.config.graphApiVersion}/${this.config.phoneNumberId}/messages`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(message)
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(`WhatsApp API ${response.status}: ${responseText}`);
    }

    return responseText ? JSON.parse(responseText) : {};
  }
}

export function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true;
  if (!signatureHeader?.startsWith("sha256=")) return false;

  const expectedHex = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const providedHex = signatureHeader.slice("sha256=".length);

  const expected = Buffer.from(expectedHex, "hex");
  const provided = Buffer.from(providedHex, "hex");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
