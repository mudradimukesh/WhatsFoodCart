import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export class InMemoryOrderStore {
  constructor(initialOrders = []) {
    this.orders = new Map(initialOrders.map((order) => [order.id, order]));
  }

  createOrder(userPhone, itemId) {
    const order = {
      id: createOrderId(),
      userPhone,
      itemId,
      selections: {},
      status: "selecting_modifiers",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.orders.set(order.id, order);
    this.save();
    return order;
  }

  findById(id) {
    return this.orders.get(id) ?? null;
  }

  findActiveOrderForUser(userPhone) {
    const activeStatuses = new Set(["selecting_modifiers", "awaiting_payment", "paid", "awaiting_location"]);
    return [...this.orders.values()]
      .filter((order) => order.userPhone === userPhone && activeStatuses.has(order.status))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  }

  setSelection(orderId, groupId, optionId) {
    const order = mustFind(this.orders, orderId);
    order.selections[groupId] = optionId;
    touch(order);
    this.save();
    return order;
  }

  updateStatus(orderId, status, extra = {}) {
    const order = mustFind(this.orders, orderId);
    Object.assign(order, extra, { status });
    touch(order);
    this.save();
    return order;
  }

  setLocation(orderId, location) {
    return this.updateStatus(orderId, "location_received", { location });
  }

  list() {
    return [...this.orders.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  save() {}
}

export class JsonOrderStore extends InMemoryOrderStore {
  constructor(filePath) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const initialOrders = fs.existsSync(filePath)
      ? JSON.parse(fs.readFileSync(filePath, "utf8"))
      : [];
    super(initialOrders);
    this.filePath = filePath;
  }

  save() {
    if (!this.filePath) return;
    fs.writeFileSync(this.filePath, `${JSON.stringify(this.list(), null, 2)}\n`);
  }
}

function mustFind(orders, id) {
  const order = orders.get(id);
  if (!order) throw new Error(`Order not found: ${id}`);
  return order;
}

function touch(order) {
  order.updatedAt = new Date().toISOString();
}

function createOrderId() {
  return `ord_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}
