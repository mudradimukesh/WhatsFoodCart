import { calculateOrder, formatMoney } from "./menu.js";

function trimForWhatsApp(value, maxLength) {
  const text = String(value ?? "").trim();
  if (text.length <= maxLength) return text;
  return text.slice(0, Math.max(0, maxLength - 1)).trimEnd();
}

function moneyDelta(amount, currency) {
  if (!amount) return "Included";
  return `+${formatMoney(amount, currency)}`;
}

export function textMessage(to, body) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: {
      preview_url: false,
      body: trimForWhatsApp(body, 4096)
    }
  };
}

export function menuListMessage(to, menu) {
  const currency = menu.store?.currency ?? "INR";
  const sections = menu.categories
    .map((category) => ({
      title: trimForWhatsApp(category.title, 24),
      rows: category.items.map((item) => ({
        id: `item:${item.id}`,
        title: trimForWhatsApp(item.name, 24),
        description: trimForWhatsApp(`${formatMoney(item.price, currency)} - ${item.description ?? ""}`, 72)
      }))
    }))
    .filter((section) => section.rows.length > 0);

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "list",
      header: {
        type: "text",
        text: trimForWhatsApp(menu.store?.name ?? "Menu", 60)
      },
      body: {
        text: "Choose an item from the menu."
      },
      footer: {
        text: "Reply menu anytime"
      },
      action: {
        button: "Open menu",
        sections
      }
    }
  };
}

export function modifierListMessage(to, item, group, currency = "INR") {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "list",
      header: {
        type: "text",
        text: trimForWhatsApp(item.name, 60)
      },
      body: {
        text: trimForWhatsApp(group.label, 4096)
      },
      action: {
        button: "Choose",
        sections: [
          {
            title: trimForWhatsApp(group.label, 24),
            rows: group.options.map((option) => ({
              id: `mod:${group.id}:${option.id}`,
              title: trimForWhatsApp(option.label, 24),
              description: trimForWhatsApp(moneyDelta(option.priceDelta ?? 0, currency), 72)
            }))
          }
        ]
      }
    }
  };
}

export function checkoutCtaMessage(to, order, menu, paymentUrl) {
  const summary = orderSummary(order, menu);

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "cta_url",
      body: {
        text: trimForWhatsApp(`${summary}\n\nTap below to pay.`, 1024)
      },
      footer: {
        text: "Secure checkout"
      },
      action: {
        name: "cta_url",
        parameters: {
          display_text: "Pay now",
          url: paymentUrl
        }
      }
    }
  };
}

export function locationRequestMessage(to, storeName) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "location_request_message",
      body: {
        text: `Payment received. Please share your delivery location with ${storeName}.`
      },
      action: {
        name: "send_location"
      }
    }
  };
}

export function storeLocationMessage(to, store) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "location",
    location: {
      latitude: store.latitude,
      longitude: store.longitude,
      name: store.name,
      address: store.address
    }
  };
}

export function whatsAppOrderDetailsMessage(to, order, menu, config) {
  const calculated = calculateOrder(menu, order);
  const amount = amountObject(calculated.total);
  const parameters = {
    reference_id: order.id,
    type: config.payments.goodsType,
    currency: calculated.currency,
    total_amount: amount,
    payment_settings: paymentSettings(order, config),
    order: {
      status: "pending",
      type: "quick_pay",
      items: [
        {
          retailer_id: calculated.item.id,
          name: trimForWhatsApp(calculated.item.name, 60),
          amount: amountObject(calculated.subtotal),
          quantity: 1,
          country_of_origin: "India",
          importer_name: trimForWhatsApp(config.store.name, 60),
          importer_address: trimForWhatsApp(config.store.address || "India", 100)
        }
      ],
      subtotal: amountObject(calculated.subtotal),
      tax: {
        ...amountObject(calculated.tax),
        description: "Tax"
      },
      shipping: {
        ...amountObject(0),
        description: "Delivery/pickup after location"
      },
      discount: {
        ...amountObject(0),
        description: "No discount"
      }
    }
  };

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "order_details",
      body: {
        text: trimForWhatsApp(orderSummary(order, menu), 1024)
      },
      footer: {
        text: "Review and pay"
      },
      action: {
        name: "review_and_pay",
        parameters: config.payments.parametersAsString ? JSON.stringify(parameters) : parameters
      }
    }
  };
}

export function whatsAppOrderStatusMessage(to, order, status, description, config) {
  const parameters = {
    reference_id: order.id,
    order: {
      status,
      description: trimForWhatsApp(description, 120)
    }
  };

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "order_status",
      body: {
        text: trimForWhatsApp(description, 1024)
      },
      action: {
        name: "review_order",
        parameters: config.payments.parametersAsString ? JSON.stringify(parameters) : parameters
      }
    }
  };
}

export function orderSummary(order, menu) {
  const calculated = calculateOrder(menu, order);
  const lines = calculated.lines
    .map((line) => `- ${line.name}: ${formatMoney(line.amount, calculated.currency)}`)
    .join("\n");

  return [
    `Order ${order.id}`,
    lines,
    `Subtotal: ${formatMoney(calculated.subtotal, calculated.currency)}`,
    `Tax: ${formatMoney(calculated.tax, calculated.currency)}`,
    `Total: ${formatMoney(calculated.total, calculated.currency)}`
  ].join("\n");
}

function amountObject(value) {
  return {
    offset: 100,
    value
  };
}

function paymentSettings(order, config) {
  const gateway = {
    type: config.payments.provider,
    configuration_name: config.payments.configurationName
  };

  if (config.payments.provider === "razorpay") {
    gateway.razorpay = {
      receipt: order.id,
      notes: {
        order_id: order.id
      }
    };
  }

  return {
    type: "payment_gateway",
    payment_gateway: gateway
  };
}
