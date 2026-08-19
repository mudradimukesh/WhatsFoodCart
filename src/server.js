import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { getConfig } from "./config.js";
import { MenuBot } from "./bot.js";
import { loadMenu, saveMenu } from "./menu.js";
import { externalPaymentStatus, isCapturedPayment } from "./payments.js";
import { JsonOrderStore } from "./store.js";
import { verifyMetaSignature, WhatsAppClient } from "./whatsapp.js";

const config = getConfig();
let menu = loadMenu(config.menuPath);
const store = new JsonOrderStore(path.join(config.runtimeDir, "orders.json"));
const whatsapp = new WhatsAppClient(config.whatsapp);
let bot = createBot();

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(config.port, config.host, () => {
  const displayHost = config.host === "0.0.0.0" ? "localhost" : config.host;
  console.log(`WhatsApp menu extension listening on http://${displayHost}:${config.port}`);
  if (config.whatsapp.dryRun) {
    console.log("DRY_RUN is enabled. Outbound WhatsApp messages will be printed instead of sent.");
  }
});

function createBot() {
  return new MenuBot({ menu, store, whatsapp, config });
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "GET" && url.pathname === "/health") {
    return sendJson(res, 200, { ok: true, dryRun: config.whatsapp.dryRun });
  }

  if (req.method === "GET" && url.pathname === "/webhook") {
    return verifyWebhook(url, res);
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    return receiveWhatsAppWebhook(req, res);
  }

  if (url.pathname === "/admin/menu") {
    return adminMenu(req, res);
  }

  if (req.method === "GET" && url.pathname === "/admin/orders") {
    if (!isAdmin(req)) return sendJson(res, 401, { error: "Unauthorized" });
    return sendJson(res, 200, { orders: store.list() });
  }

  if (req.method === "POST" && url.pathname === "/webhooks/payment") {
    return receiveExternalPaymentWebhook(req, res);
  }

  if (url.pathname.startsWith("/mock-pay/")) {
    return mockPay(req, res, url.pathname.split("/").at(-1));
  }

  sendJson(res, 404, { error: "Not found" });
}

function verifyWebhook(url, res) {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === config.verifyToken) {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end(challenge ?? "");
    return;
  }

  sendJson(res, 403, { error: "Webhook verification failed." });
}

async function receiveWhatsAppWebhook(req, res) {
  const rawBody = await readBody(req);
  const signature = req.headers["x-hub-signature-256"];

  if (!verifyMetaSignature(rawBody, signature, config.metaAppSecret)) {
    return sendJson(res, 401, { error: "Invalid Meta signature." });
  }

  const payload = JSON.parse(rawBody.toString("utf8"));
  const actions = await bot.handleWhatsAppWebhook(payload);
  sendJson(res, 200, { ok: true, actions });
}

async function receiveExternalPaymentWebhook(req, res) {
  if (config.payments.webhookSecret) {
    const provided = req.headers["x-payment-webhook-secret"];
    if (provided !== config.payments.webhookSecret) {
      return sendJson(res, 401, { error: "Invalid payment webhook secret." });
    }
  }

  const payload = await readJson(req);
  const payment = externalPaymentStatus(payload);
  if (!isCapturedPayment(payment.status)) {
    return sendJson(res, 202, { ok: true, ignored: true, status: payment.status });
  }

  const action = await bot.handlePaymentCaptured(payment.referenceId, payload.recipient_id, payment.raw);
  sendJson(res, 200, { ok: true, action });
}

async function adminMenu(req, res) {
  if (!isAdmin(req)) return sendJson(res, 401, { error: "Unauthorized" });

  if (req.method === "GET") {
    return sendJson(res, 200, menu);
  }

  if (req.method === "PUT") {
    const nextMenu = await readJson(req);
    saveMenu(config.menuPath, nextMenu);
    menu = nextMenu;
    bot = createBot();
    return sendJson(res, 200, { ok: true, menu });
  }

  sendJson(res, 405, { error: "Method not allowed" });
}

async function mockPay(req, res, orderId) {
  if (config.payments.mode !== "mock") {
    return sendJson(res, 404, { error: "Mock payments are disabled." });
  }

  const order = store.findById(orderId);
  if (!order) return sendJson(res, 404, { error: "Order not found." });

  if (req.method === "GET") {
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mock Payment</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; max-width: 36rem; }
    button { background: #075e54; color: white; border: 0; border-radius: .4rem; padding: .85rem 1rem; font-size: 1rem; cursor: pointer; }
  </style>
</head>
<body>
  <h1>Mock payment</h1>
  <p>Order <strong>${escapeHtml(order.id)}</strong></p>
  <p>Total: <strong>${escapeHtml(order.currency ?? "")} ${((order.total ?? 0) / 100).toFixed(2)}</strong></p>
  <form method="post"><button type="submit">Mark payment successful</button></form>
</body>
</html>`;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }

  if (req.method === "POST") {
    const action = await bot.handlePaymentCaptured(order.id, order.userPhone, { provider: "mock" });
    res.writeHead(303, { Location: `/mock-pay/${order.id}?paid=1` });
    res.end(JSON.stringify({ ok: true, action }));
    return;
  }

  sendJson(res, 405, { error: "Method not allowed" });
}

function isAdmin(req) {
  if (!config.adminApiKey) return true;
  return req.headers.authorization === `Bearer ${config.adminApiKey}`;
}

async function readJson(req) {
  return JSON.parse((await readBody(req)).toString("utf8") || "{}");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload, null, 2));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export { server };
