import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MenuBot } from "../src/bot.js";
import { loadMenu } from "../src/menu.js";
import { InMemoryOrderStore } from "../src/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

class FakeWhatsApp {
  constructor() {
    this.messages = [];
  }

  async send(message) {
    this.messages.push(message);
    return { ok: true };
  }
}

function testConfig() {
  return {
    appBaseUrl: "https://example.test",
    store: {
      name: "Cafe Codex",
      address: "MG Road",
      latitude: 12.975284,
      longitude: 77.609902,
      requestCustomerLocation: true,
      sendStoreLocationAfterPayment: false
    },
    payments: {
      mode: "mock",
      linkBaseUrl: "",
      webhookSecret: "",
      provider: "razorpay",
      configurationName: "test",
      parametersAsString: true,
      goodsType: "physical-goods"
    }
  };
}

function interactiveListReply(id) {
  return {
    type: "interactive",
    interactive: {
      list_reply: { id }
    }
  };
}

test("ordering flow asks modifiers, requests payment, then requests location", async () => {
  const menu = loadMenu(path.join(root, "data", "menu.json"));
  const store = new InMemoryOrderStore();
  const whatsapp = new FakeWhatsApp();
  const bot = new MenuBot({ menu, store, whatsapp, config: testConfig() });

  await bot.handleIncomingMessage({
    from: "919999999999",
    message: { type: "text", text: { body: "menu" } }
  });
  assert.equal(whatsapp.messages.at(-1).interactive.type, "list");

  await bot.handleIncomingMessage({
    from: "919999999999",
    message: interactiveListReply("item:latte")
  });
  assert.equal(whatsapp.messages.at(-1).interactive.body.text, "Choose milk");

  await bot.handleIncomingMessage({
    from: "919999999999",
    message: interactiveListReply("mod:milk:oat")
  });
  assert.equal(whatsapp.messages.at(-1).interactive.body.text, "Choose size");

  await bot.handleIncomingMessage({
    from: "919999999999",
    message: interactiveListReply("mod:size:regular")
  });
  const checkout = whatsapp.messages.at(-1);
  assert.equal(checkout.interactive.type, "cta_url");
  assert.equal(checkout.interactive.action.parameters.display_text, "Pay now");

  const order = store.findActiveOrderForUser("919999999999");
  assert.equal(order.status, "awaiting_payment");
  assert.equal(order.total, 23100);

  await bot.handlePaymentCaptured(order.id, "919999999999", { provider: "mock" });
  assert.equal(whatsapp.messages.at(-1).interactive.type, "location_request_message");
  assert.equal(store.findById(order.id).status, "awaiting_location");

  await bot.handleIncomingMessage({
    from: "919999999999",
    message: {
      type: "location",
      location: {
        latitude: 12.9,
        longitude: 77.6,
        address: "Customer address"
      }
    }
  });

  const completed = store.findById(order.id);
  assert.equal(completed.status, "location_received");
  assert.equal(completed.location.address, "Customer address");
});
