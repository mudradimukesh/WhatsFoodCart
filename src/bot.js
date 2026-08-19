import {
  calculateOrder,
  findItem,
  findModifierGroup,
  findModifierOption,
  getNextModifierGroup
} from "./menu.js";
import {
  locationRequestMessage,
  menuListMessage,
  modifierListMessage,
  storeLocationMessage,
  textMessage,
  whatsAppOrderStatusMessage
} from "./messages.js";
import { isCapturedPayment, paymentMessage, whatsAppPaymentStatuses } from "./payments.js";
import { incomingMessageEvents, interactiveReplyId, textBody } from "./webhook.js";

export class MenuBot {
  constructor({ menu, store, whatsapp, config }) {
    this.menu = menu;
    this.store = store;
    this.whatsapp = whatsapp;
    this.config = config;
  }

  async handleWhatsAppWebhook(payload) {
    const actions = [];

    for (const status of whatsAppPaymentStatuses(payload)) {
      if (isCapturedPayment(status.status)) {
        actions.push(await this.handlePaymentCaptured(status.referenceId, status.recipientId, status.raw));
      }
    }

    for (const event of incomingMessageEvents(payload)) {
      actions.push(await this.handleIncomingMessage(event));
    }

    return actions.filter(Boolean);
  }

  async handleIncomingMessage({ from, message }) {
    const replyId = interactiveReplyId(message);

    if (message.type === "location") {
      return this.handleLocation(from, message.location);
    }

    if (replyId?.startsWith("item:")) {
      return this.handleItemSelection(from, replyId.slice("item:".length));
    }

    if (replyId?.startsWith("mod:")) {
      const [, groupId, optionId] = replyId.split(":");
      return this.handleModifierSelection(from, groupId, optionId);
    }

    const text = textBody(message).trim().toLowerCase();
    if (["hi", "hello", "start", "menu", "order"].some((keyword) => text.includes(keyword))) {
      await this.whatsapp.send(menuListMessage(from, this.menu));
      return { type: "menu_sent", to: from };
    }

    if (text.includes("cancel")) {
      const order = this.store.findActiveOrderForUser(from);
      if (order && ["selecting_modifiers", "awaiting_payment"].includes(order.status)) {
        this.store.updateStatus(order.id, "canceled");
        await this.whatsapp.send(textMessage(from, "No problem. Your current order has been canceled. Reply menu to start again."));
        return { type: "order_canceled", to: from };
      }

      if (order) {
        await this.whatsapp.send(textMessage(from, `Order ${order.id} is already paid. Send your location to complete it.`));
        return { type: "paid_order_not_canceled", to: from, orderId: order.id };
      }

      await this.whatsapp.send(textMessage(from, "There is no active order to cancel. Reply menu to start."));
      return { type: "no_order_to_cancel", to: from };
    }

    await this.whatsapp.send(textMessage(from, "Reply menu to see available items."));
    return { type: "fallback_sent", to: from };
  }

  async handleItemSelection(to, itemId) {
    const item = findItem(this.menu, itemId);
    if (!item) {
      await this.whatsapp.send(textMessage(to, "Sorry, I could not find that item. Here is the menu again."));
      await this.whatsapp.send(menuListMessage(to, this.menu));
      return { type: "unknown_item", to, itemId };
    }

    const order = this.store.createOrder(to, item.id);
    const nextGroup = getNextModifierGroup(item, order.selections);
    if (nextGroup) {
      await this.whatsapp.send(modifierListMessage(to, item, nextGroup, this.menu.store?.currency));
      return { type: "modifier_requested", orderId: order.id, groupId: nextGroup.id };
    }

    return this.sendCheckout(to, order);
  }

  async handleModifierSelection(to, groupId, optionId) {
    const order = this.store.findActiveOrderForUser(to);
    if (!order || order.status !== "selecting_modifiers") {
      await this.whatsapp.send(textMessage(to, "Please choose an item first. Reply menu to start."));
      return { type: "missing_order", to };
    }

    const item = findItem(this.menu, order.itemId);
    const group = item ? findModifierGroup(item, groupId) : null;
    const option = group ? findModifierOption(group, optionId) : null;
    if (!item || !group || !option) {
      await this.whatsapp.send(textMessage(to, "That option is not available. Reply menu to restart your order."));
      return { type: "unknown_modifier", to, groupId, optionId };
    }

    const updated = this.store.setSelection(order.id, group.id, option.id);
    const nextGroup = getNextModifierGroup(item, updated.selections);
    if (nextGroup) {
      await this.whatsapp.send(modifierListMessage(to, item, nextGroup, this.menu.store?.currency));
      return { type: "modifier_requested", orderId: order.id, groupId: nextGroup.id };
    }

    return this.sendCheckout(to, updated);
  }

  async sendCheckout(to, order) {
    const calculated = calculateOrder(this.menu, order);
    const updated = this.store.updateStatus(order.id, "awaiting_payment", {
      subtotal: calculated.subtotal,
      tax: calculated.tax,
      total: calculated.total,
      currency: calculated.currency
    });

    await this.whatsapp.send(paymentMessage(to, updated, this.menu, this.config));
    return { type: "payment_requested", orderId: order.id, total: calculated.total };
  }

  async handlePaymentCaptured(referenceId, recipientId, paymentData = {}) {
    if (!referenceId) return null;

    const order = this.store.findById(referenceId);
    if (!order) return { type: "payment_for_unknown_order", referenceId };
    if (["awaiting_location", "location_received"].includes(order.status) && order.payment?.status === "captured") {
      return { type: "payment_already_captured", orderId: order.id };
    }

    const paidOrder = this.store.updateStatus(order.id, "paid", {
      payment: {
        status: "captured",
        capturedAt: new Date().toISOString(),
        data: paymentData
      }
    });

    if (this.config.payments.mode === "whatsapp_order_details") {
      await this.whatsapp.send(whatsAppOrderStatusMessage(
        paidOrder.userPhone,
        paidOrder,
        "processing",
        "Payment received. We are preparing your order.",
        this.config
      ));
    }

    if (this.config.store.requestCustomerLocation) {
      this.store.updateStatus(order.id, "awaiting_location");
      await this.whatsapp.send(locationRequestMessage(paidOrder.userPhone, this.config.store.name));
    }

    if (this.config.store.sendStoreLocationAfterPayment && hasStoreLocation(this.config.store)) {
      await this.whatsapp.send(storeLocationMessage(paidOrder.userPhone, this.config.store));
    }

    return { type: "payment_captured", orderId: order.id, recipientId };
  }

  async handleLocation(to, location) {
    const order = this.store.findActiveOrderForUser(to);
    if (!order || !["paid", "awaiting_location"].includes(order.status)) {
      await this.whatsapp.send(textMessage(to, "Thanks. Reply menu when you are ready to place an order."));
      return { type: "location_without_paid_order", to };
    }

    this.store.setLocation(order.id, {
      latitude: location.latitude,
      longitude: location.longitude,
      name: location.name,
      address: location.address,
      receivedAt: new Date().toISOString()
    });

    await this.whatsapp.send(textMessage(to, `Location received for order ${order.id}. We will prepare it now.`));
    return { type: "location_received", orderId: order.id };
  }
}

function hasStoreLocation(store) {
  return Number.isFinite(store.latitude) && Number.isFinite(store.longitude);
}
