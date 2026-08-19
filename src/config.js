import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const defaultMenuPath = path.join(projectRoot, "data", "menu.json");
export const defaultRuntimeDir = path.join(projectRoot, "runtime");

function boolEnv(name, fallback = false) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function intEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
}

function numberEnv(name, fallback = null) {
  const value = Number.parseFloat(process.env[name] ?? "");
  return Number.isFinite(value) ? value : fallback;
}

export function getConfig() {
  const accessToken = process.env.META_ACCESS_TOKEN ?? "";
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID ?? "";

  return {
    port: intEnv("PORT", 3000),
    host: process.env.HOST ?? "0.0.0.0",
    appBaseUrl: process.env.APP_BASE_URL ?? `http://localhost:${intEnv("PORT", 3000)}`,
    adminApiKey: process.env.ADMIN_API_KEY ?? "",
    menuPath: process.env.MENU_PATH ?? defaultMenuPath,
    runtimeDir: process.env.RUNTIME_DIR ?? defaultRuntimeDir,
    currency: process.env.CURRENCY ?? "INR",
    verifyToken: process.env.VERIFY_TOKEN ?? "",
    metaAppSecret: process.env.META_APP_SECRET ?? "",
    whatsapp: {
      graphApiVersion: process.env.GRAPH_API_VERSION ?? "v25.0",
      phoneNumberId,
      accessToken,
      dryRun: boolEnv("DRY_RUN", !accessToken || !phoneNumberId)
    },
    store: {
      name: process.env.STORE_NAME ?? "Cafe Codex",
      address: process.env.STORE_ADDRESS ?? "",
      latitude: numberEnv("STORE_LATITUDE"),
      longitude: numberEnv("STORE_LONGITUDE"),
      requestCustomerLocation: boolEnv("REQUEST_CUSTOMER_LOCATION", true),
      sendStoreLocationAfterPayment: boolEnv("SEND_STORE_LOCATION_AFTER_PAYMENT", false)
    },
    payments: {
      mode: process.env.PAYMENT_MODE ?? "mock",
      linkBaseUrl: process.env.PAYMENT_LINK_BASE_URL ?? "",
      webhookSecret: process.env.PAYMENT_WEBHOOK_SECRET ?? "",
      provider: process.env.WHATSAPP_PAYMENT_PROVIDER ?? "razorpay",
      configurationName: process.env.WHATSAPP_PAYMENT_CONFIGURATION ?? "",
      parametersAsString: boolEnv("WHATSAPP_PAYMENT_PARAMETERS_AS_STRING", true),
      goodsType: process.env.ORDER_GOODS_TYPE ?? "physical-goods"
    }
  };
}
