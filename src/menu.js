import fs from "node:fs";

export function loadMenu(menuPath) {
  const menu = JSON.parse(fs.readFileSync(menuPath, "utf8"));
  validateMenu(menu);
  return menu;
}

export function saveMenu(menuPath, menu) {
  validateMenu(menu);
  fs.writeFileSync(menuPath, `${JSON.stringify(menu, null, 2)}\n`);
}

export function validateMenu(menu) {
  if (!menu || typeof menu !== "object") throw new Error("Menu must be an object.");
  if (!Array.isArray(menu.categories)) throw new Error("Menu must contain categories[].");

  const itemIds = new Set();
  for (const category of menu.categories) {
    requireText(category.id, "category.id");
    requireText(category.title, "category.title");
    if (!Array.isArray(category.items)) throw new Error(`Category ${category.id} must contain items[].`);

    for (const item of category.items) {
      requireText(item.id, "item.id");
      requireText(item.name, `item.name for ${item.id}`);
      requireMoney(item.price, `item.price for ${item.id}`);
      if (itemIds.has(item.id)) throw new Error(`Duplicate item id: ${item.id}`);
      itemIds.add(item.id);

      const modifierGroups = item.modifierGroups ?? [];
      if (!Array.isArray(modifierGroups)) throw new Error(`modifierGroups must be an array for ${item.id}.`);
      for (const group of modifierGroups) {
        requireText(group.id, `modifier group id for ${item.id}`);
        requireText(group.label, `modifier group label for ${item.id}.${group.id}`);
        if (!Array.isArray(group.options) || group.options.length === 0) {
          throw new Error(`Modifier group ${item.id}.${group.id} must contain options[].`);
        }
        if (group.options.length > 10) {
          throw new Error(`Modifier group ${item.id}.${group.id} has too many options for a WhatsApp list message.`);
        }
        const optionIds = new Set();
        for (const option of group.options) {
          requireText(option.id, `modifier option id for ${item.id}.${group.id}`);
          requireText(option.label, `modifier option label for ${item.id}.${group.id}.${option.id}`);
          requireMoney(option.priceDelta ?? 0, `priceDelta for ${item.id}.${group.id}.${option.id}`);
          if (optionIds.has(option.id)) {
            throw new Error(`Duplicate option id: ${item.id}.${group.id}.${option.id}`);
          }
          optionIds.add(option.id);
        }
      }
    }
  }

  if (itemIds.size > 10) {
    throw new Error("This sample uses WhatsApp list messages, which support up to 10 menu rows.");
  }
}

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${field} must be a non-empty string.`);
  }
}

function requireMoney(value, field) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative integer in minor currency units.`);
  }
}

export function findItem(menu, itemId) {
  for (const category of menu.categories) {
    const item = category.items.find((candidate) => candidate.id === itemId);
    if (item) return item;
  }
  return null;
}

export function findModifierGroup(item, groupId) {
  return (item.modifierGroups ?? []).find((group) => group.id === groupId) ?? null;
}

export function findModifierOption(group, optionId) {
  return group.options.find((option) => option.id === optionId) ?? null;
}

export function getNextModifierGroup(item, selections) {
  return (item.modifierGroups ?? []).find((group) => !selections[group.id]) ?? null;
}

export function calculateOrder(menu, order) {
  const item = findItem(menu, order.itemId);
  if (!item) throw new Error(`Unknown menu item: ${order.itemId}`);

  const lines = [
    {
      name: item.name,
      amount: item.price
    }
  ];

  let subtotal = item.price;
  for (const group of item.modifierGroups ?? []) {
    const optionId = order.selections[group.id];
    if (!optionId) continue;

    const option = findModifierOption(group, optionId);
    if (!option) throw new Error(`Unknown modifier option: ${group.id}.${optionId}`);

    const amount = option.priceDelta ?? 0;
    subtotal += amount;
    lines.push({
      name: `${group.label}: ${option.label}`,
      amount
    });
  }

  const taxPercent = menu.store?.taxPercent ?? 0;
  const tax = Math.round(subtotal * (taxPercent / 100));
  const total = subtotal + tax;

  return {
    item,
    subtotal,
    tax,
    total,
    lines,
    currency: menu.store?.currency ?? "INR"
  };
}

export function formatMoney(minorUnits, currency = "INR") {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(minorUnits / 100);
}
