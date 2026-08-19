# WhatsApp Menu Extension

This is a WhatsApp Business Cloud API scaffold for a cafe/restaurant ordering flow:

1. Customer sends `menu`.
2. WhatsApp sends an interactive menu list.
3. Customer chooses an item.
4. WhatsApp asks ingredient/customization questions, such as `Regular milk` or `Oat milk`.
5. WhatsApp sends a payment button.
6. After payment succeeds, the bot asks the customer to share their location in WhatsApp.
7. When the location arrives, the order is marked `location_received`.

WhatsApp does not support installable third-party “extensions” inside the consumer app. The production way to do this is a WhatsApp Business Platform webhook service like this one.

## Files

- `data/menu.json` - editable menu, prices, categories, and ingredient options.
- `src/server.js` - HTTP server, webhook verification, admin API, payment webhook, mock payment page.
- `src/bot.js` - conversation state machine.
- `src/messages.js` - WhatsApp interactive message payloads.
- `src/payments.js` - mock, payment-link, and native WhatsApp order-details payment modes.
- `test/bot.test.js` - end-to-end unit test for the order flow.

## Quick Start

```bash
cp .env.example .env
npm test
DRY_RUN=true npm start
```

Open:

```text
http://localhost:3000/health
```

In `DRY_RUN=true`, outbound WhatsApp messages are printed to the terminal instead of sent to Meta.

## Configure WhatsApp

Set these values in `.env`:

```bash
GRAPH_API_VERSION=v25.0
WHATSAPP_PHONE_NUMBER_ID=your_phone_number_id
META_ACCESS_TOKEN=your_access_token
VERIFY_TOKEN=your_custom_verify_token
APP_BASE_URL=https://your-public-https-domain.example
```

Configure your Meta webhook callback URL:

```text
https://your-public-https-domain.example/webhook
```

Use your `VERIFY_TOKEN` during webhook setup.

## Create or Edit the Menu

Edit `data/menu.json` directly, or use the admin API.

Read the menu:

```bash
curl -H "Authorization: Bearer $ADMIN_API_KEY" \
  http://localhost:3000/admin/menu
```

Replace the menu:

```bash
curl -X PUT \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -H "Content-Type: application/json" \
  --data @data/menu.json \
  http://localhost:3000/admin/menu
```

Prices are stored in minor currency units. For INR, `18000` means `₹180.00`.

## Payment Modes

### Mock Mode

Use this for local development:

```bash
HOST=127.0.0.1
PAYMENT_MODE=mock
APP_BASE_URL=http://localhost:3000
```

The customer receives a button to `/mock-pay/:orderId`; clicking “Mark payment successful” triggers the same post-payment location flow.

### Payment Link Mode

Use this when your payment gateway creates normal checkout URLs:

```bash
PAYMENT_MODE=payment_link
PAYMENT_LINK_BASE_URL=https://checkout.example.com/pay
PAYMENT_WEBHOOK_SECRET=choose-a-secret
```

Your gateway should call:

```http
POST /webhooks/payment
X-Payment-Webhook-Secret: choose-a-secret
Content-Type: application/json

{
  "reference_id": "ord_xxx",
  "status": "captured"
}
```

Accepted success statuses are `captured`, `success`, `paid`, and `completed`.

### Native WhatsApp Payments Mode

For supported WhatsApp Payments API regions/providers, use:

```bash
PAYMENT_MODE=whatsapp_order_details
WHATSAPP_PAYMENT_PROVIDER=razorpay
WHATSAPP_PAYMENT_CONFIGURATION=your-meta-payment-configuration-name
WHATSAPP_PAYMENT_PARAMETERS_AS_STRING=true
```

This sends an `interactive.order_details` payload with `review_and_pay`, then listens for WhatsApp payment status webhooks. Provider setup is done in WhatsApp Business Manager and may require BillDesk, Razorpay, PayU, or Zaakpay for India.

Important: WhatsApp payment webhooks should be verified against the provider/payment lookup API before fulfilling high-value orders.

## Customer Location

After payment is captured, the bot sends a `location_request_message`, which opens WhatsApp’s native location sharing UI. The incoming location webhook stores latitude, longitude, name, and address on the order.

To send your store location after payment too:

```bash
SEND_STORE_LOCATION_AFTER_PAYMENT=true
STORE_LATITUDE=12.975284
STORE_LONGITUDE=77.609902
STORE_ADDRESS=MG Road, Bengaluru, Karnataka, India
```
