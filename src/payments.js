import { calculateOrder } from "./menu.js";
import { checkoutCtaMessage, whatsAppOrderDetailsMessage } from "./messages.js";

export function paymentMessage(to, order, menu, config) {
  if (config.payments.mode === "whatsapp_order_details") {
    assertWhatsAppPaymentConfig(config);
    return whatsAppOrderDetailsMessage(to, order, menu, config);
  }

  return checkoutCtaMessage(to, order, menu, paymentUrl(order, menu, config));
}

export function paymentUrl(order, menu, config) {
  const calculated = calculateOrder(menu, order);

  if (config.payments.mode === "mock") {
    return new URL(`/mock-pay/${order.id}`, config.appBaseUrl).toString();
  }

  if (!config.payments.linkBaseUrl) {
    throw new Error("PAYMENT_LINK_BASE_URL is required when PAYMENT_MODE=payment_link.");
  }

  const url = new URL(config.payments.linkBaseUrl);
  url.searchParams.set("reference_id", order.id);
  url.searchParams.set("amount", String(calculated.total));
  url.searchParams.set("currency", calculated.currency);
  return url.toString();
}

export function externalPaymentStatus(payload) {
  const referenceId = payload.reference_id ?? payload.referenceId ?? payload.order_id ?? payload.orderId;
  const status = String(payload.status ?? payload.payment_status ?? "").toLowerCase();

  return {
    referenceId,
    status,
    raw: payload
  };
}

export function whatsAppPaymentStatuses(payload) {
  const statuses = [];

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      for (const status of value.statuses ?? []) {
        if (status.type !== "payment" && !status.payment) continue;

        statuses.push({
          recipientId: status.recipient_id,
          referenceId: status.payment?.reference_id,
          status: String(status.status ?? status.payment?.status ?? "").toLowerCase(),
          raw: status
        });
      }
    }
  }

  return statuses;
}

export function isCapturedPayment(status) {
  return ["captured", "success", "paid", "completed"].includes(String(status ?? "").toLowerCase());
}

function assertWhatsAppPaymentConfig(config) {
  if (!config.payments.configurationName) {
    throw new Error("WHATSAPP_PAYMENT_CONFIGURATION is required when PAYMENT_MODE=whatsapp_order_details.");
  }
}
