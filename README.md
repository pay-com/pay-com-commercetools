# Pay.com connector for commercetools

Take cards, Apple Pay, Google Pay, PayPal, bank payments and the other payment methods of your Pay.com account on a
storefront built on commercetools Composable Commerce. The connector runs in commercetools Connect. Card details are
entered in frames hosted by Pay.com and never reach your storefront or the connector.

When the customer places the order, the connector checks the cart and locks it at its exact total. It creates the order
after it has confirmed the payment with Pay.com, server to server.

## What's in this repository

| Folder | Application |
|---|---|
| `service` | The API that your storefront, the Merchant Center and Pay.com call |
| `event` | Runs captures, refunds and cancellations asked for in commercetools |
| `job` | Checks open payments every 5 minutes |
| `enabler` | The browser component your storefront mounts |
| `mc-app` | The Pay.com application for the Merchant Center |

`connect.yaml` describes them to commercetools Connect.

## Requirements

- A commercetools Composable Commerce project with Connect and the Merchant Center
- A storefront with a backend that can create commercetools sessions (an API client with the `manage_sessions` scope)
- A [Pay.com](https://pay.com) account

## Deploy

### 1. Create an API client

In the Merchant Center, create an API client for the connector with these scopes:

```text
manage_payments
manage_orders
manage_customers
view_sessions
manage_locked_carts
manage_key_value_documents
manage_payment_methods
manage_types
manage_states
manage_subscriptions
introspect_oauth_tokens
view_shipping_methods
```

Add `manage_recurring_payment_jobs` if you use Recurring Orders, and `manage_connectors_deployments` if you want to
disconnect a Pay.com account from the Merchant Center.

### 2. Create a Pay.com API key

In the [Pay.com dashboard](https://dashboard.pay.com), go to **Developers** → **API keys** and create one key per
environment. A sandbox key starts with `sk-pay-com-sandbox-`, a live key with `sk-pay-com-live-`.

- Create the key for one workspace. A live key for several workspaces doesn't work with the plugin.
- A live key also needs network access: allow the public IP addresses your deployment sends requests from. If
  commercetools can't give you fixed addresses, ask Pay.com support to allow **Any network** for your organization.
- Give the key these permissions:

| Resource | Level |
|---|---|
| Payment sessions, Setup sessions | Write |
| Charges | Read, or Write if you use Recurring Orders |
| Holds, Refunds | Write |
| Payment methods, Payment method domains | Write |
| Customers, Merchants, Configuration sets | Read |

Pay.com shows the full key once, when you create it.

### 3. Register the Merchant Center application

In the Merchant Center, register a custom application with the entry point `pay-com` and the permissions **View** and
**Manage**. Note its application ID for the next step. Any URL works for now.

### 4. Create the connector and deploy it

Create a connector from this repository and deploy it to your project, in the Merchant Center or with the
[commercetools CLI](https://docs.commercetools.com/connect/cli):

```bash
commercetools connect connectorstaged create \
  --key pay-com \
  --name "Pay.com" \
  --repository-url https://github.com/pay-com/pay-com-commercetools.git \
  --repository-tag 1.0.0 \
  --creator-email you@example.com \
  --supported-regions europe-west1.gcp

commercetools connect connectorstaged publish --key pay-com
```

A connector that you publish for your own use can be deployed only to the projects you list in it. commercetools
describes this in [Get started with Connect](https://docs.commercetools.com/connect/getting-started).

When you deploy, set the [configuration](#configuration). `service`, `event` and `job` take the same values. The first
deployment creates the connector's custom types, its review states and its subscription to your project's messages.

### 5. Finish the set-up

1. Set the custom application's URL to the URL of the deployed `mc-app`, and install the application in your project.
2. Give your teams the application's **View** permission, and **Manage** to those who change settings or decide held
   payments.
3. Set `PAY_COM_SERVICE_URL` to the URL of the deployed `service` for `event`, `job` and `mc-app`, and redeploy.

### 6. Add the webhook

In the Pay.com dashboard, add a webhook endpoint for each environment, with the `service` URL and this path:

```text
https://<service-url>/webhooks/pay-com
```

Subscribe it to these events:

```text
payment_session.completed
payment_session.failed
charge.succeeded
charge.failed
charge.pending
charge.refunded
hold.requires_capture
hold.succeeded
hold.captured
hold.failed
hold.canceled
refund.succeeded
refund.failed
```

Set the endpoint's signing secret as `PAY_COM_SANDBOX_WEBHOOK_SECRET` or `PAY_COM_LIVE_WEBHOOK_SECRET` and redeploy.

### 7. Test, then go live

`PAY_COM_ENVIRONMENT` is `sandbox` by default. [Connect your storefront](#connect-your-storefront), then place an order
with a [test card](https://docs.pay.com/get-started/test-your-integration/test-cards). To take real payments, set `PAY_COM_ENVIRONMENT` to `live` and redeploy.

### Update

Point the connector at the new version's tag, publish it and redeploy:

```bash
commercetools connect connectorstaged update --key pay-com --repository-tag <version>
commercetools connect connectorstaged publish --key pay-com
commercetools connect deployment redeploy --key <deployment-key> --update-connector
```

## Configuration

### Pay.com

The keys and secrets are secured configuration, which commercetools stores encrypted.

| Variable | Default | What it does |
|---|---|---|
| `PAY_COM_ENVIRONMENT` | `sandbox` | `sandbox` takes test payments with the sandbox key, `live` takes real payments with the live key. |
| `PAY_COM_SANDBOX_API_KEY`, `PAY_COM_LIVE_API_KEY` | | The API key of each environment. |
| `PAY_COM_SANDBOX_WEBHOOK_SECRET`, `PAY_COM_LIVE_WEBHOOK_SECRET` | | The webhook signing secret of each environment. |
| `PAY_COM_SANDBOX_WEBHOOK_SECRET_PREVIOUS`, `PAY_COM_LIVE_WEBHOOK_SECRET_PREVIOUS` | | The old secret, while you replace one. Remove it after 24 hours. |

### Payments

You can also change these in the Pay.com application in the Merchant Center. Changes there apply within a minute, need no
redeploy, and win over the deployment's configuration.

| Variable | Default | What it does |
|---|---|---|
| `PAY_COM_CAPTURE_MODE` | `automatic` | `automatic` charges when the customer pays. `after_order` authorizes, creates the order, then captures. `manual` only authorizes. See [Authorize and capture](#authorize-and-capture). |
| `PAY_COM_PAYMENT_FORM` | `fields` | `fields` shows card fields that look like your own inputs and your own list of payment methods. `dropin` shows Pay.com's form with every method in it. |
| `PAY_COM_SAVED_CARDS` | `true` | Signed-in customers save cards and pay with them later. |
| `PAY_COM_EXPRESS_CART` | `true` | Apple Pay and Google Pay buttons on the cart and mini-cart. |
| `PAY_COM_EXPRESS_PRODUCT` | `true` | The buttons on product pages. |
| `PAY_COM_EXPRESS_CHECKOUT` | `true` | The buttons at the top of the checkout. |
| `PAY_COM_EXPRESS_REQUIRED_FIELDS` | | Fields your storefront needs before an order, separated by commas. Use `custom.<name>` for a custom field. Express checkout is hidden when a wallet can't fill one of them. With `phone`, the wallet asks for a phone number. |
| `PAY_COM_EXPRESS_FILLABLE_FIELDS` | | Required fields that your storefront fills in some other way, so they don't hide express checkout. |

### Orders and carts

| Variable | Default | What it does |
|---|---|---|
| `PAY_COM_MERCHANT_RETURN_URL` | Required | Where customers land after paying, unless the commercetools session has a `merchantReturnUrl`. |
| `PAY_COM_REFERENCE_PREFIX` | | Put before the order number in the Pay.com dashboard. Use a different prefix for each storefront on the same Pay.com account. |
| `PAY_COM_ORDER_NUMBER_PREFIX` | | Prefix of the order numbers the connector makes, when the session has no `futureOrderNumber`. |
| `PAY_COM_CAPTURE_ON` | `Shipped,Delivered,Complete` | The shipment states, and the order state `Complete`, that capture an authorized payment. |
| `PAY_COM_LOCK_CART` | `true` | Locks the cart while it is being paid. |
| `PAY_COM_PENDING_TIMEOUT_MINUTES` | `120` | How long an unpaid cart stays locked. |
| `PAY_COM_SESSION_LIMIT` | `20` | How many payment sessions one visitor can start in 15 minutes. |
| `PAY_COM_ALLOWED_ORIGINS` | `*` | The storefront origins that may call the service, separated by commas. |

### commercetools

| Variable | Default | What it does |
|---|---|---|
| `CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET` | Required | Your project and the connector's API client. |
| `CTP_AUTH_URL`, `CTP_API_URL`, `CTP_SESSION_URL`, `CTP_CHECKOUT_URL`, `CTP_CONNECT_URL` | `europe-west1.gcp` | The URLs of your project's region. |
| `CTP_JWKS_URL`, `CTP_JWT_ISSUER` | `europe-west1.gcp` | The Merchant Center's key set and token issuer in your region. |
| `PAY_COM_SERVICE_URL` | | The `service` application's URL. |
| `PAY_COM_DEPLOYMENT_KEY` | | This deployment's key. Needed to disconnect an account from the Merchant Center. |
| `PAY_COM_MC_APP_ENTRY_POINT` | `pay-com` | The Merchant Center application's entry point. |

### The Merchant Center application

| Variable | Default | What it does |
|---|---|---|
| `CUSTOM_APPLICATION_ID` | Required | The ID of the custom application you registered. |
| `ENTRY_POINT_URI_PATH` | `pay-com` | Its entry point, the same as `PAY_COM_MC_APP_ENTRY_POINT`. |
| `CLOUD_IDENTIFIER` | `gcp-eu` | Your Merchant Center region: `gcp-eu`, `gcp-us`, `gcp-au`, `aws-eu` or `aws-us`. |
| `PAY_COM_SERVICE_URL` | Required | The `service` application's URL. |

## Connect your storefront

### 1. Create a session for the cart

When the customer reaches the payment step, your backend creates a commercetools session for the cart and gives its ID
to the browser:

```bash
curl -X POST "https://session.europe-west1.gcp.commercetools.com/<project-key>/sessions" \
  -H "Authorization: Bearer <access-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "cart": { "cartRef": { "id": "<cart-id>" } },
    "metadata": {
      "processorUrl": "<service-url>",
      "merchantReturnUrl": "https://shop.example.com/checkout/complete"
    }
  }'
```

| `metadata` | What it does |
|---|---|
| `processorUrl` | The `service` URL. |
| `merchantReturnUrl` | Where the customer lands after paying. |
| `futureOrderNumber` | The order's number. Without it, the connector makes one. |
| `nothingToShip` | `true` when nothing in the cart ships. The cart then needs no shipping method, but still a shipping address. |

### 2. Mount the payment form

Load `<enabler-url>/pay-com-enabler.js`, which defines `PayComEnabler`, or import the ES module
`<enabler-url>/pay-com-enabler.es.js`.

```html
<link rel="stylesheet" href="<enabler-url>/pay-com-method-fields.css">
<div id="methods"></div>
<div id="card">
  <div id="card-number"></div>
  <div id="card-expiry"></div>
  <div id="card-cvv"></div>
</div>
<div id="wallet-button"></div>
<div id="pay-com"></div>
<button id="place-order">Place order</button>
```

```js
const enabler = new PayComEnabler({ processorUrl: '<service-url>', sessionId, onError: showMessage })

const payment = await enabler.mount({
  dropIn: '#pay-com',
  fields: {
    inputs: { number: '#card-number', expiry: '#card-expiry', cvv: '#card-cvv' },
    card: '#card',
    methods: '#methods',
    inheritStyleFrom: '#email',
    wallets: { container: '#wallet-button', inList: true }
  },
  onMethodChange: ({ wallet }) => { placeOrder.hidden = wallet }
})

placeOrder.onclick = () => payment.submit()
backToCart.onclick = () => payment.release()
```

- `submit()` checks the cart, locks it and pays. Errors for the customer go to `onError`.
- Call `release()` before the customer changes the cart. It unlocks the cart.
- Call `updateTotal('60.00')` whenever your page shows another total. If the cart costs something else when the customer
  pays, nothing is charged, the cart is unlocked and `onError` gets a message.
- While a wallet is picked, hide your own button. The wallet's button pays.

The Pay.com form appears in `dropIn` when `PAY_COM_PAYMENT_FORM` is `dropin`, when you leave out `fields`, and when card
fields can't be used for the cart.

### Options of `new PayComEnabler()`

| Option | What it does |
|---|---|
| `processorUrl` | The `service` URL. Required. |
| `sessionId` | The commercetools session's ID. Required. |
| `locale` | The language of the payment form. |
| `onError(message)` | Gets a message to show the customer. |
| `redirect(url)` | Replaces the redirect after paying, for example with your router. |
| `logos` | The folder of the payment method logos. By default the enabler's own. `''` shows none. |

### Options of `mount()`

| Option | What it does |
|---|---|
| `dropIn` | Where Pay.com's form is shown. Required. |
| `fields.inputs` | The containers of the card inputs: `number`, `expiry`, and optionally `cvv` and `name`. |
| `fields.card` | The element around the card inputs. It is hidden while another method is picked. |
| `fields.methods` | Where the list of payment methods is shown. |
| `fields.inheritStyleFrom` | One of your own inputs. The card inputs copy its font, colors, border, background and height. |
| `fields.fieldStyle` | Text styles for the states `base`, `focus`, `invalid` and `complete`. |
| `fields.placeholders` | Placeholders for `number`, `expiry` and `cvv`. `''` shows none. |
| `fields.onFieldState(field, state)` | Runs when an input's `focused`, `filled` or `error` changes. Use it for floating labels. |
| `fields.wallets` | `container` for the wallet buttons. With `inList: true`, the wallets are part of the list. With `separate`, `containerFor(type)` gives each wallet its own container. |
| `fields.cardholderName()` | Returns the cardholder's name when you have no `name` input. |
| `fields.methodFieldsFor(type)` | With `separate`: the container for a method's own inputs, such as a BLIK code. |
| `fields.methodFieldClasses` | Your CSS classes for those inputs: `field`, `label`, `input`, `select`, `checkbox`, `description`, `error`. |
| `fields.prefill()` | Returns values for those inputs: `email`, `phone`, `first_name`, `last_name`, `country`. |
| `fields.messages` | The form's texts in the customer's language. |
| `separate` | Shows each payment method as an option of your own. See below. |
| `initialMethod` | The method to pick first. |
| `onMethodChange(method)` | Runs when the picked method changes, with `type`, `name` and `wallet`. |

The card inputs' containers get the classes `pay-com-field--focused`, `pay-com-field--filled` and
`pay-com-field--invalid`.

### Each payment method as your own option

`paymentOptions()` returns the methods to show for the cart. Render them in your own list and tell the form which one
the customer picks:

```js
const options = await enabler.paymentOptions()
// [{ type: 'card', name: 'Card' }, { type: 'applepay', name: 'Apple Pay', wallet: true }, { type: 'paypal', … }]
renderOptions(options)

const payment = await enabler.mount({
  dropIn: '#pay-com',
  fields: {
    inputs: { number: '#card-number', expiry: '#card-expiry', cvv: '#card-cvv' },
    card: '#card',
    methods: '#other-methods',
    wallets: { container: '#wallets', inList: true, containerFor: type => `#option-${type} .wallet` },
    methodFieldsFor: type => `#option-${type} .method-fields`
  },
  separate: true,
  onMethodChange: ({ wallet }) => { placeOrder.hidden = wallet }
})
onOptionPicked = type => payment.select(type)
```

Each option has a `type` and a `name`, and where they apply a `logo`, `wallet` (its own button pays), `leaves` (the
customer goes to the provider's site) and `fields` (inputs the method needs). The option `other` stands for the methods
listed in `fields.methods`. `select()` returns `false` when the method isn't available. An option with `fields` needs a
container from `methodFieldsFor`.

### 3. Show the result

After paying, the customer lands on `merchantReturnUrl` with these query parameters:

- `paymentReference`: the ID of the commercetools payment.
- `orderNumber`: the order's number, once there is an order.
- `result`:

| `result` | What to show |
|---|---|
| `succeeded` | The order confirmation. |
| `in_progress` | The payment is still being processed. The customer doesn't need to pay again. The order follows when it clears. |
| `review` | The order was received and the payment is being checked. |
| `open`, `unknown` | No payment was received yet. A customer who just paid shouldn't pay again and gets an email. Others can try again. |
| `failed` | The payment failed. The customer can pay the cart again. |

Load the order with your own credentials before you show it. Anyone can change a URL.

### Express checkout

Apple Pay and Google Pay buttons let customers pay without your checkout form. The wallet provides the name, email and
addresses, and commercetools calculates shipping and tax.

```js
await enabler.express('#express')                                         // cart, mini-cart
await enabler.express('#express', { product: { sku, quantity } })         // product page: buys only this product
await enabler.express('#checkout-express', { location: 'checkout' })      // top of the checkout
```

At the top of the checkout, use the same `enabler` as for the payment form. The buttons are side by side.
`{ layout: 'column' }` stacks them. `express()` returns `null` and hides the container when express checkout is off or a
required field can't be filled. Carts whose tax you set yourself (`taxMode: External`) can't use the buttons on product
pages.

### Saved cards

With `PAY_COM_SAVED_CARDS`, signed-in customers can save cards. With Pay.com's form, they can do so while paying. With
card fields, use `addCard()` on an account page.

```js
const cards = await payment.savedCards()        // [{ id, brand, last4, expMonth, expYear, … }]
payment.useSavedCard(cards[0].id)               // submit() pays with this card. null: back to the form
await payment.deleteSavedCard(cards[0].id)      // also deletes it at Pay.com

const card = await enabler.addCard('#new-card') // account page, with a session for the customer's cart
saveButton.onclick = () => card.save()
```

Pay.com stores the card. The connector stores its brand, last four digits, expiry date and an ID that works only with
your Pay.com account.

### Apple Pay domain

Apple Pay works only on domains registered with Apple:

1. On your storefront's domain, proxy `/.well-known/apple-developer-merchantid-domain-association` to the same path on
   the `service`. The domain must be on HTTPS.
2. In the Merchant Center, open the Pay.com application, enter the domain under **Apple Pay domains** and click
   **Register**. Register it in each environment you use.

## Recurring Orders

Each cycle of a commercetools Recurring Order is charged to the card saved with its first order. The API key needs the
**Charges** permission at the **Write** level for this.

- The card is saved without asking the customer, also when `PAY_COM_SAVED_CARDS` is off. It is used only for the
  Recurring Order and isn't listed among the customer's saved cards.
- When the first cycle costs nothing, the card is saved without a charge.
- Recurring Orders are paid by card, and can't be bought with express checkout.

## Orders and payments

### How a payment shows in commercetools

| Payment | Order | Payment transaction |
|---|---|---|
| Paid | Created, payment state `Paid` | `Charge`, `Success` |
| Authorized, not captured | Created, payment state `Pending` | `Authorization`, `Success` |
| Waiting for funds, such as a bank debit | Created, payment state `Pending` | `Charge`, `Pending`, then `Success` or `Failure` |
| Failed | Not created. The cart is unlocked. | `Failure` |
| Needs your review | Created, payment state `Pending` | The payment is in the state `pay-com-review`, with the reason. |

The connector learns the result when the customer returns, from the webhook, and from a job every 5 minutes. An order
is created even when the customer closes the browser after paying.

commercetools checks stock and runs your order API Extensions when the order is created, which is after the payment. If
it refuses the order, the connector refunds the payment and unlocks the cart. With `PAY_COM_CAPTURE_MODE=after_order`,
the payment is only authorized at that point, so a refused order releases an authorization instead.

Your cart API Extensions run before the payment, when the cart is locked, and can refuse it.

A payment that completes after its cart was released still creates the order if the cart is unchanged. Otherwise it is
refunded.

### Authorize and capture

With `PAY_COM_CAPTURE_MODE=manual`, the payment is reserved. It is captured when a shipment or the order reaches a state
in `PAY_COM_CAPTURE_ON`, or when you capture it yourself. Cancelling the order releases it. Capture within seven days.
After that the authorization expires.

### Capture, refund and cancel

Use any of these:

- The payment's actions in the Merchant Center
- commercetools' payment intents API: `capturePayment`, `refundPayment`, `cancelPayment` and `reversePayment`
- A transaction in the state `Initial` that you add to the payment through the API. The connector runs it and sets its
  state.

Captures and refunds can be partial. A refund made in the Pay.com dashboard is added to the payment. If a bank rejects a
refund, its transaction becomes `Failure` and the order's payment state `CreditOwed`.

### Payments to review

A payment is held for review when the amount or currency paid doesn't match the cart, or when it is disputed. In the
Pay.com application in the Merchant Center, open **Held payments** and choose **Accept** to keep it or **Deny** to return
the money. You can also move the payment to the state `pay-com-review-accepted` or `pay-com-review-denied`.

## The service's API

The enabler calls these routes for you. Storefront routes take the commercetools session in the `x-session-id` header.

| Route | What it does |
|---|---|
| `POST /payments/session` | The cart's payment session |
| `POST /payments/attach` | Checks and locks the cart, and sets the session to its exact total |
| `POST /payments/release` | Unlocks the cart |
| `GET /payments/methods` | The payment methods of your Pay.com account |
| `GET /payments/return` | Confirms the payment and sends the customer to `merchantReturnUrl` |
| `GET /saved-cards`, `DELETE /saved-cards/{id}` | The customer's saved cards |
| `POST /saved-cards/setup`, `POST /saved-cards/setup/complete` | Adds a card |
| `POST /express/session`, `/express/quote`, `/express/place` | Express checkout |
| `GET /operations/config` | The payment form, SDK URL and express settings for the storefront |
| `GET /operations/status`, `GET /operations/payment-components` | The connector's health and payment components, for the Merchant Center |
| `POST /operations/payment-intents/{id}` | Captures, refunds, cancels or reverses a payment |
| `GET /operations/review`, `POST /operations/review/{id}` | Held payments. Send `{"decision": "accept"}` or `{"decision": "deny"}` with a `manage_orders` token. |
| `GET /operations/apple-pay/domains`, `POST /operations/apple-pay/domains` | Apple Pay domains. Send `{"domains": ["shop.example.com"]}` with a `manage_project` token. |
| `POST /webhooks/pay-com` | Receives Pay.com's webhook events |

## Data and external services

| Host | Used for |
|---|---|
| `js.pay.com`, and `js.staging.pay.com` in the sandbox | The enabler loads Pay.com's JavaScript and payment frames. The connector downloads Apple's domain file from here at most once a day. |
| `api.pay.com`, and `api.sandbox.pay.com` in the sandbox | The connector creates, confirms, captures and refunds payments, manages saved cards and registers your Apple Pay domains. |

The connector sends Pay.com the cart's amount and currency, the order number, the billing and shipping details, and a
random ID for the customer.

If your storefront has a Content Security Policy, allow these hosts, and the `service` and `enabler` URLs. The wallets
and Click to Pay load their own scripts.

| Directive | Hosts |
|---|---|
| `script-src` | `*.pay.com`, `pay.google.com`, `applepay.cdn-apple.com`, `www.paypal.com`, `www.sandbox.paypal.com`, `www.paypalobjects.com`, `secure.checkout.visa.com`, `sandbox.secure.checkout.visa.com` |
| `frame-src` | `*.pay.com`, `pay.google.com`, `www.paypal.com`, `www.sandbox.paypal.com`, `secure.checkout.visa.com`, `sandbox.secure.checkout.visa.com`, `src.mastercard.com`, `sandbox.src.mastercard.com`, `vts.auth.visa.com`, `sbx.vts.auth.visa.com`, `embed.lottiefiles.com` |
| `connect-src` | `*.pay.com`, `pay.google.com`, `google.com`, `www.paypal.com`, `www.sandbox.paypal.com`, `secure.checkout.visa.com`, `sandbox.secure.checkout.visa.com`, `src.mastercard.com`, `sandbox.src.mastercard.com` |
| `img-src` | `*.pay.com`, `www.gstatic.com`, `www.paypalobjects.com`, `t.paypal.com`, `assets.mastercard.com`, `*.assets.mastercard.com` |
| `form-action` | `*.pay.com` |

See Pay.com's [privacy policy](https://pay.com/legal/privacy-policy).

## Troubleshooting

| Problem | What to check |
|---|---|
| `not_configured` errors | The environment in `PAY_COM_ENVIRONMENT` has a key. The error's `message` names the variable to set. |
| A key isn't accepted | The key matches the environment and is for one workspace. For a live key, its network access allows your deployment (`403 network_not_allowed` in the logs says it doesn't). The Merchant Center application shows whether Pay.com accepts the key. |
| A payment method is missing | It is turned on in the Pay.com dashboard, and available for the cart's currency, country and amount. Click **Refresh** under **Your payment methods** in the Merchant Center application. |
| Apple Pay doesn't show | The domain is registered in the current environment, the page is on HTTPS, and the browser supports Apple Pay. |
| Express checkout doesn't show | Its setting is on, and every field in `PAY_COM_EXPRESS_REQUIRED_FIELDS` can be filled. `GET /operations/config` says which field hides it. |
| `cart_changed` errors | The cart costs something else than your page shows. Call `updateTotal()` after every change. |
| Orders are created only after some minutes | The webhook's URL, events and signing secret. |
| "Too many attempts" | A customer started more payment sessions than `PAY_COM_SESSION_LIMIT` allows in 15 minutes. |

`commercetools connect deployment logs --key <deployment-key>` shows the connector's logs. Keys, secrets and card data
are never logged.

## Uninstall

Remove the payment form from your storefront first, and wait until no carts are being paid. Then delete the deployment.
Its subscription is removed. The connector's custom types stay, because payments use them. Delete the API key and the
webhook endpoint in the Pay.com dashboard as well.

## Support

- [Documentation](https://docs.pay.com/payments/plugins/commercetools)
- Contact Pay.com support from your [dashboard](https://dashboard.pay.com). Don't post API keys or customer data in
  GitHub issues.

## License

[MIT](LICENSE)
