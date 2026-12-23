// src/core/checkout/contact-details.ts
var COUNTRIES = new Set(
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(" ")
);

// src/core/checkout/session-lifetime.ts
var MINUTES = 1440;
var REUSE_MS = 23 * 60 * 6e4;
var CLOCK_SKEW_MS = 5 * 6e4;
var SessionLifetime = {
  MINUTES,
  REUSE_MS,
  /** Whether a kept session can still be shown. createdAt: ms, when it was created or last refreshed; unknown is not fresh. */
  isFresh(createdAt, now = Date.now()) {
    return typeof createdAt === "number" && createdAt <= now + CLOCK_SKEW_MS && now - createdAt < REUSE_MS;
  }
};

// src/core/api/stack.ts
var ENVIRONMENTS = ["live", "sandbox"];
var STACKS = {
  production: {
    issuer: "https://login.pay.com",
    // Merchants enter API keys.
    connect: false,
    apis: {
      live: { api: "https://api.pay.com/v1", sdk: "https://js.pay.com/v1" },
      sandbox: { api: "https://api.sandbox.pay.com/v1", sdk: "https://js.staging.pay.com/v1" }
    }
  }
};
function isEnvironment(value) {
  return value === "live" || value === "sandbox";
}
var Stack = class _Stack {
  constructor(name) {
    this.name = name;
  }
  static production() {
    return new _Stack("production");
  }
  static all() {
    return Object.keys(STACKS).map((name) => _Stack.named(name));
  }
  static named(name) {
    if (!Object.hasOwn(STACKS, name)) {
      throw new RangeError(`Unknown Pay.com stack "${name}".`);
    }
    return new _Stack(name);
  }
  /** The sign-in service of "Connect with Pay.com". */
  issuer() {
    return this.hosts().issuer;
  }
  connectAvailable() {
    return this.hosts().connect;
  }
  apiBaseUrl(environment) {
    return this.hosts().apis[environment].api;
  }
  /** The Pay.com JS SDK for sessions made on that API. Always loaded from Pay.com, never bundled. */
  sdkUrl(environment) {
    return this.hosts().apis[environment].sdk;
  }
  hosts() {
    return STACKS[this.name];
  }
};

// src/core/order/order.ts
var OrderState = {
  PENDING: "pending",
  PROCESSING: "processing",
  AUTHORIZED: "authorized",
  PAID: "paid",
  ON_HOLD: "on_hold",
  FAILED: "failed",
  CANCELLED: "cancelled",
  REFUNDED: "refunded"
};
var CLOSED_STATES = [OrderState.FAILED, OrderState.CANCELLED, OrderState.REFUNDED];
var SETTLED_STATES = [OrderState.PROCESSING, OrderState.AUTHORIZED, OrderState.PAID];

// src/core/support/redact.ts
function redactText(text2) {
  return text2.replace(/\b(pm|tok)_[A-Za-z0-9_]+/g, "$1_\u2026").replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]").replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[ip]");
}

// src/core/webhook/event.ts
var ORDER_PAYMENT_TYPES = [
  "payment_session.completed",
  "payment_session.failed",
  "charge.succeeded",
  "charge.failed",
  "charge.pending",
  "hold.requires_capture",
  "hold.succeeded",
  "hold.captured",
  "hold.failed",
  "hold.canceled"
];
var REFUND_TYPES = ["charge.refunded", "refund.succeeded", "refund.failed"];

// src/connector/ct/client.ts
var CtError = class extends Error {
  constructor(status, code, message, errors = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.name = "CtError";
  }
  /** The version given is not the resource's current one: someone changed it first. */
  isConcurrentModification() {
    return this.status === 409 || this.code === "ConcurrentModification";
  }
  isNotFound() {
    return this.status === 404;
  }
  /** commercetools refused the request itself (validation, stock, an API Extension), not a transient failure. */
  isRefusal() {
    return this.status === 400 || this.status === 409;
  }
};
var TIMEOUT_MS = 15e3;
var CommercetoolsClient = class {
  constructor(config, fetchImpl = fetch, now = () => Date.now()) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.now = now;
  }
  token = null;
  // Carts
  getCart(id) {
    return this.api("GET", `/carts/${enc(id)}`);
  }
  createCart(draft) {
    return this.api("POST", "/carts", draft);
  }
  updateCart(id, version, actions) {
    return this.api("POST", `/carts/${enc(id)}`, { version, actions });
  }
  deleteCart(id, version) {
    return this.api("DELETE", `/carts/${enc(id)}`, void 0, { version });
  }
  // Payments
  getPayment(id) {
    return this.api("GET", `/payments/${enc(id)}`);
  }
  queryPayments(where, options = {}) {
    return this.api("GET", "/payments", void 0, { where, limit: options.limit ?? 50, sort: options.sort });
  }
  createPayment(draft) {
    return this.api("POST", "/payments", draft);
  }
  updatePayment(id, version, actions) {
    return this.api("POST", `/payments/${enc(id)}`, { version, actions });
  }
  // Orders
  createOrderFromCart(draft) {
    return this.api("POST", "/orders", {
      cart: { typeId: "cart", id: draft.cartId },
      version: draft.version,
      orderNumber: draft.orderNumber,
      paymentState: draft.paymentState,
      orderState: "Open"
    });
  }
  getOrder(id) {
    return this.api("GET", `/orders/${enc(id)}`);
  }
  queryOrders(where, limit = 20) {
    return this.api("GET", "/orders", void 0, { where, limit });
  }
  updateOrder(id, version, actions) {
    return this.api("POST", `/orders/${enc(id)}`, { version, actions });
  }
  // Customers
  getCustomer(id) {
    return this.api("GET", `/customers/${enc(id)}`);
  }
  updateCustomer(id, version, actions) {
    return this.api("POST", `/customers/${enc(id)}`, { version, actions });
  }
  // Custom objects: the connector's own storage (cart sessions, locks, the webhook queue).
  async getCustomObject(container, key) {
    try {
      return await this.api("GET", `/custom-objects/${enc(container)}/${enc(key)}`);
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        return null;
      }
      throw error;
    }
  }
  /** version 0 creates only if absent; a version updates only that version. Either way 409 otherwise. */
  putCustomObject(container, key, value, version) {
    return this.api("POST", "/custom-objects", { container, key, value, ...version !== void 0 && { version } });
  }
  queryCustomObjects(container, where = [], options = {}) {
    return this.api("GET", `/custom-objects/${enc(container)}`, void 0, { where, limit: options.limit ?? 50, sort: options.sort });
  }
  async deleteCustomObject(container, key, version) {
    try {
      await this.api("DELETE", `/custom-objects/${enc(container)}/${enc(key)}`, void 0, { version });
    } catch (error) {
      if (!(error instanceof CtError && error.isNotFound())) {
        throw error;
      }
    }
  }
  // Stored payment methods
  queryPaymentMethods(where) {
    return this.api("GET", "/payment-methods", void 0, { where, limit: 100 });
  }
  getPaymentMethod(id) {
    return this.api("GET", `/payment-methods/${enc(id)}`);
  }
  createPaymentMethod(draft) {
    return this.api("POST", "/payment-methods", draft);
  }
  deletePaymentMethod(id, version) {
    return this.api("DELETE", `/payment-methods/${enc(id)}`, void 0, { version });
  }
  // Types, states, subscriptions (post-deploy)
  async getByKey(endpoint, key) {
    try {
      return await this.api("GET", `/${endpoint}/key=${enc(key)}`);
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        return null;
      }
      throw error;
    }
  }
  getById(endpoint, id) {
    return this.api("GET", `/${endpoint}/${enc(id)}`);
  }
  create(endpoint, draft) {
    return this.api("POST", `/${endpoint}`, draft);
  }
  updateByKey(endpoint, key, version, actions) {
    return this.api("POST", `/${endpoint}/key=${enc(key)}`, { version, actions });
  }
  updateById(endpoint, id, version, actions) {
    return this.api("POST", `/${endpoint}/${enc(id)}`, { version, actions });
  }
  deleteByKey(endpoint, key, version) {
    return this.api("DELETE", `/${endpoint}/key=${enc(key)}`, void 0, { version });
  }
  matchingShippingMethods(cartId) {
    return this.api("GET", "/shipping-methods/matching-cart", void 0, { cartId });
  }
  // Session API: what a storefront's x-session-id is bound to.
  async getSession(id) {
    try {
      return await this.call("GET", `${base(this.config.sessionUrl)}/${enc(this.config.projectKey)}/sessions/${enc(id)}`);
    } catch (error) {
      if (error instanceof CtError && (error.isNotFound() || error.status === 400)) {
        return null;
      }
      throw error;
    }
  }
  /** Checkout API: let commercetools Checkout charge a stored payment method for a recurring cart. */
  createRecurringPaymentJob(originPaymentId, paymentMethodId) {
    return this.call("POST", `${base(this.config.checkoutUrl)}/${enc(this.config.projectKey)}/recurring-payment-jobs`, {
      originPayment: { typeId: "payment", id: originPaymentId },
      paymentMethod: { typeId: "payment-method", id: paymentMethodId },
      status: { state: "Initial" }
    });
  }
  /** Connect API: this deployment's version and status ("Deployed", "Deploying", …). */
  getDeployment(deploymentKey) {
    return this.call("GET", this.deploymentUrl(deploymentKey));
  }
  /** Connect API: redeploy this deployment with new configuration values. Refused while it deploys. */
  async redeploy(deploymentKey, configurationValues) {
    const { version } = await this.getDeployment(deploymentKey);
    return this.call("POST", this.deploymentUrl(deploymentKey), { version, actions: [{ action: "redeploy", skipScripts: true, configurationValues }] });
  }
  deploymentUrl(deploymentKey) {
    return `${base(this.config.connectUrl)}/${enc(this.config.projectKey)}/deployments/key=${enc(deploymentKey)}`;
  }
  /** OAuth token introspection: is a bearer token active, and with which scopes. */
  async introspect(token) {
    const response = await this.fetchImpl(`${base(this.config.authUrl)}/oauth/introspect`, {
      method: "POST",
      headers: { Authorization: this.basic(), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) {
      throw new CtError(response.status, "introspection_failed", "commercetools could not check the token.");
    }
    const body = await response.json();
    return { active: body.active === true, scope: body.scope ?? "", ...body.client_id !== void 0 && { clientId: body.client_id } };
  }
  api(method, path, body, query) {
    return this.call(method, `${base(this.config.apiUrl)}/${enc(this.config.projectKey)}${path}`, body, query);
  }
  async call(method, url, body, query) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query ?? {})) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item !== void 0) {
          params.append(name, String(item));
        }
      }
    }
    const target = params.size > 0 ? `${url}?${params.toString()}` : url;
    for (let attempt = 0; ; attempt++) {
      const response = await this.fetchImpl(target, {
        method,
        headers: {
          Authorization: `Bearer ${await this.accessToken()}`,
          Accept: "application/json",
          ...body !== void 0 && { "Content-Type": "application/json" }
        },
        ...body !== void 0 && { body: JSON.stringify(body) },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (response.status === 401 && attempt === 0) {
        this.token = null;
        continue;
      }
      const text2 = await response.text();
      const decoded = decode(text2, response.ok);
      if (!response.ok) {
        const errors = Array.isArray(decoded["errors"]) ? decoded["errors"] : [];
        const code = typeof errors[0]?.["code"] === "string" ? errors[0]["code"] : String(response.status);
        const message = typeof decoded["message"] === "string" ? decoded["message"] : `commercetools answered ${response.status}.`;
        throw new CtError(response.status, code, redactText(message), errors);
      }
      return decoded;
    }
  }
  async accessToken() {
    if (this.token && this.token.expiresAt > this.now() + 6e4) {
      return this.token.value;
    }
    const response = await this.fetchImpl(`${base(this.config.authUrl)}/oauth/token`, {
      method: "POST",
      headers: { Authorization: this.basic(), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) {
      throw new CtError(response.status, "auth_failed", "The connector could not authenticate with commercetools.");
    }
    const body = await response.json();
    this.token = { value: body.access_token, expiresAt: this.now() + body.expires_in * 1e3 };
    return this.token.value;
  }
  basic() {
    return `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64")}`;
  }
};
function decode(text2, ok) {
  try {
    return text2 === "" ? {} : JSON.parse(text2);
  } catch (error) {
    if (ok) {
      throw error;
    }
    return {};
  }
}
function enc(value) {
  return encodeURIComponent(value);
}
function base(url) {
  return url.replace(/\/+$/, "");
}

// src/connector/apple-pay.ts
var REFRESH_MS = 24 * 60 * 6e4;

// src/connector/config.ts
var CREDENTIAL_FIELDS = {
  apiKey: "API_KEY",
  webhookSecret: "WEBHOOK_SECRET",
  previousWebhookSecret: "WEBHOOK_SECRET_PREVIOUS",
  previousWebhookSecretUntil: "WEBHOOK_SECRET_PREVIOUS_UNTIL",
  webhookEndpointId: "WEBHOOK_ENDPOINT_ID",
  keySite: "KEY_SITE",
  connection: "CONNECTION"
};
function credentialName(stack, environment, field2) {
  return `${settingPrefix(stack)}${environment.toUpperCase()}_${CREDENTIAL_FIELDS[field2]}`;
}
function settingPrefix(stack) {
  return "PAY_COM_";
}
function text(env, name, fallback = "") {
  const value = env[name];
  return value === void 0 ? fallback : value.trim();
}
function flag(env, name, fallback) {
  const value = text(env, name).toLowerCase();
  return value === "" ? fallback : value === "true" || value === "1" || value === "yes";
}
function credentials(env, stack, environment) {
  const read = (field2) => text(env, credentialName(stack, environment, field2));
  const until = Number(read("previousWebhookSecretUntil"));
  return {
    apiKey: read("apiKey"),
    webhookSecret: read("webhookSecret"),
    previousWebhookSecret: read("previousWebhookSecret"),
    previousWebhookSecretUntil: Number.isFinite(until) ? until : 0,
    webhookEndpointId: read("webhookEndpointId"),
    keySite: read("keySite"),
    connection: read("connection")
  };
}
function loadConfig(env) {
  let stack = Stack.production();
  const environmentSetting = text(env, `${settingPrefix(stack)}ENVIRONMENT`, "sandbox");
  if (!isEnvironment(environmentSetting)) {
    throw new RangeError('PAY_COM_ENVIRONMENT must be "live" or "sandbox".');
  }
  const captureMode = text(env, "PAY_COM_CAPTURE_MODE", "automatic");
  if (captureMode !== "automatic" && captureMode !== "after_order" && captureMode !== "manual") {
    throw new RangeError("PAY_COM_CAPTURE_MODE must be automatic, after_order or manual.");
  }
  const serviceUrl = text(env, "CONNECT_SERVICE_URL", text(env, "PAY_COM_SERVICE_URL")).replace(/\/+$/, "");
  const all = (s) => Object.fromEntries(ENVIRONMENTS.map((e) => [e, credentials(env, s, e)]));
  const mcAppEntryPoint = text(env, "PAY_COM_MC_APP_ENTRY_POINT", "pay-com") || "pay-com";
  if (!/^[a-z0-9](?:[a-z0-9]|[-_](?=[a-z0-9])){1,63}$/.test(mcAppEntryPoint)) {
    throw new RangeError("PAY_COM_MC_APP_ENTRY_POINT must be the custom application's entryPointUriPath.");
  }
  return {
    ct: {
      projectKey: text(env, "CTP_PROJECT_KEY"),
      clientId: text(env, "CTP_CLIENT_ID"),
      clientSecret: text(env, "CTP_CLIENT_SECRET"),
      authUrl: text(env, "CTP_AUTH_URL", "https://auth.europe-west1.gcp.commercetools.com"),
      apiUrl: text(env, "CTP_API_URL", "https://api.europe-west1.gcp.commercetools.com"),
      sessionUrl: text(env, "CTP_SESSION_URL", "https://session.europe-west1.gcp.commercetools.com"),
      checkoutUrl: text(env, "CTP_CHECKOUT_URL", "https://checkout.europe-west1.gcp.commercetools.com"),
      connectUrl: text(env, "CTP_CONNECT_URL", "https://connect.europe-west1.gcp.commercetools.com")
    },
    jwksUrl: text(env, "CTP_JWKS_URL", "https://mc-api.europe-west1.gcp.commercetools.com/.well-known/jwks.json"),
    jwtIssuer: text(env, "CTP_JWT_ISSUER", "https://mc-api.europe-west1.gcp.commercetools.com"),
    serviceUrl,
    deploymentKey: text(env, "PAY_COM_DEPLOYMENT_KEY"),
    stack,
    environment: environmentSetting,
    credentials: Object.fromEntries(Stack.all().map((s) => [s.name, all(s)])),
    referencePrefix: text(env, "PAY_COM_REFERENCE_PREFIX"),
    orderNumberPrefix: text(env, "PAY_COM_ORDER_NUMBER_PREFIX"),
    captureMode,
    captureOn: text(env, "PAY_COM_CAPTURE_ON", "Shipped,Delivered,Complete").split(",").map((s) => s.trim()).filter(Boolean),
    savedCards: flag(env, "PAY_COM_SAVED_CARDS", true),
    // Card fields by default, as on every platform; the drop-in where the SDK has none.
    paymentForm: text(env, "PAY_COM_PAYMENT_FORM", "fields") === "dropin" ? "dropin" : "fields",
    expressCart: flag(env, "PAY_COM_EXPRESS_CART", true),
    expressProduct: flag(env, "PAY_COM_EXPRESS_PRODUCT", true),
    expressCheckout: flag(env, "PAY_COM_EXPRESS_CHECKOUT", true),
    expressRequiredFields: fieldList(text(env, "PAY_COM_EXPRESS_REQUIRED_FIELDS")),
    expressFillableFields: fieldList(text(env, "PAY_COM_EXPRESS_FILLABLE_FIELDS")),
    lockCart: flag(env, "PAY_COM_LOCK_CART", true),
    merchantReturnUrl: text(env, "PAY_COM_MERCHANT_RETURN_URL"),
    adminReturnUrl: text(env, "PAY_COM_ADMIN_RETURN_URL") || mcAppUrl(text(env, "CTP_JWT_ISSUER", "https://mc-api.europe-west1.gcp.commercetools.com"), text(env, "CTP_PROJECT_KEY"), mcAppEntryPoint),
    mcAppEntryPoint,
    allowedOrigins: text(env, "PAY_COM_ALLOWED_ORIGINS", "*").split(",").map((s) => s.trim()).filter(Boolean),
    sessionLimit: Number(text(env, "PAY_COM_SESSION_LIMIT", "20")) || 20,
    sessionWindowMs: 15 * 6e4,
    pendingTimeoutMs: (Number(text(env, "PAY_COM_PENDING_TIMEOUT_MINUTES", "120")) || 120) * 6e4,
    connectIssuer: text(env, "PAY_COM_CONNECT_ISSUER"),
    sdkUrl: text(env, "PAY_COM_SDK_URL")
  };
}
function fieldList(value) {
  return [...new Set(value.split(",").map((name) => name.trim()).filter((name) => FIELD_NAME.test(name)))].slice(0, 30);
}
var FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
function mcAppUrl(issuer, projectKey, entryPoint) {
  try {
    const url = new URL(issuer);
    if (url.protocol !== "https:" || !url.hostname.startsWith("mc-api.") || projectKey === "") {
      return "";
    }
    return `https://${url.hostname.replace(/^mc-api\./, "mc.")}/${encodeURIComponent(projectKey)}/${entryPoint}`;
  } catch {
    return "";
  }
}

// src/connector/ct/custom-types.ts
var PAYMENT_TYPE_KEY = "pay-com-payment";
var INTERACTION_TYPE_KEY = "pay-com-interaction";
var PAYMENT_METHOD_TYPE_KEY = "pay-com-payment-method";
var CUSTOMER_TYPE_KEY = "pay-com-customer";
var REVIEW_STATE = "pay-com-review";
var REVIEW_ACCEPTED_STATE = "pay-com-review-accepted";
var REVIEW_DENIED_STATE = "pay-com-review-denied";
var F = {
  state: "payComState",
  reference: "payComReference",
  orderNumber: "payComOrderNumber",
  cartId: "payComCartId",
  cartVersion: "payComCartVersion",
  cartFingerprint: "payComCartFingerprint",
  paymentId: "payComPaymentId",
  captureChargeId: "payComCaptureChargeId",
  chargeId: "payComChargeId",
  voided: "payComVoided",
  customerReference: "payComCustomerReference",
  saveMode: "payComSaveMode",
  returnTokenHash: "payComReturnTokenHash",
  browserTokenHash: "payComBrowserTokenHash",
  returnSeen: "payComReturnSeen",
  merchantReturnUrl: "payComMerchantReturnUrl",
  orderId: "payComOrderId",
  released: "payComReleased",
  closedSettled: "payComClosedSettled",
  account: "payComAccount",
  source: "payComSource",
  reviewReason: "payComReviewReason",
  reviewPaymentId: "payComReviewPaymentId",
  inProgressSince: "payComInProgressSince",
  captureDue: "payComCaptureDue",
  chargeSentAt: "payComChargeSentAt",
  failedRefunds: "payComFailedRefunds",
  storedMethodId: "payComStoredMethodId",
  setupSessionId: "payComSetupSessionId"
};
var CUSTOMER_REFERENCE_FIELD = "payComCustomerReference";
var RECURRING_ONLY_FIELD = "recurringOnly";
var STRING = { name: "String" };
function field(name, label, type = STRING) {
  return { name, label: { en: label }, required: false, type, inputHint: "SingleLine" };
}
var TYPE_DRAFTS = [
  {
    key: PAYMENT_TYPE_KEY,
    name: { en: "Pay.com payment" },
    resourceTypeIds: ["payment"],
    fieldDefinitions: [
      field(F.state, "Pay.com state"),
      field(F.reference, "Pay.com reference"),
      field(F.orderNumber, "Order number"),
      field(F.cartId, "Cart"),
      field(F.cartVersion, "Cart version", { name: "Number" }),
      field(F.cartFingerprint, "Cart fingerprint"),
      field(F.paymentId, "Pay.com charge or hold"),
      field(F.captureChargeId, "Pay.com capture charge"),
      field(F.chargeId, "Pay.com merchant-initiated charge"),
      field(F.voided, "Pay.com payments given back", { name: "Set", elementType: { name: "String" } }),
      field(F.customerReference, "Pay.com customer reference"),
      field(F.saveMode, "Save card mode"),
      field(F.returnTokenHash, "Return token hash"),
      field(F.browserTokenHash, "Browser return token hash"),
      field(F.returnSeen, "Return seen", { name: "Boolean" }),
      field(F.merchantReturnUrl, "Storefront return URL"),
      field(F.orderId, "Order"),
      field(F.released, "Released from its cart", { name: "Boolean" }),
      field(F.closedSettled, "Closed and settled", { name: "Boolean" }),
      field(F.account, "Pay.com stack and environment"),
      field(F.source, "Source"),
      field(F.reviewReason, "Review reason"),
      field(F.reviewPaymentId, "Pay.com charge or hold to review"),
      field(F.inProgressSince, "Payment in progress since (ms)", { name: "Number" }),
      field(F.captureDue, "To capture right after the order", { name: "Boolean" }),
      field(F.chargeSentAt, "Merchant-initiated charge first sent (ms)", { name: "Number" }),
      field(F.failedRefunds, "Pay.com refunds that failed", { name: "Set", elementType: { name: "String" } }),
      field(F.storedMethodId, "Stored payment method"),
      field(F.setupSessionId, "Pay.com setup session (nothing to pay now)")
    ]
  },
  {
    key: INTERACTION_TYPE_KEY,
    name: { en: "Pay.com note" },
    resourceTypeIds: ["payment-interface-interaction"],
    fieldDefinitions: [field("message", "Message"), field("trigger", "Trigger"), field("createdAt", "At")]
  },
  {
    key: PAYMENT_METHOD_TYPE_KEY,
    name: { en: "Pay.com card" },
    resourceTypeIds: ["payment-method"],
    fieldDefinitions: [
      field("brand", "Brand"),
      field("last4", "Last four digits"),
      field("expMonth", "Expiry month"),
      field("expYear", "Expiry year"),
      field("wallet", "Wallet"),
      field(RECURRING_ONLY_FIELD, "Only for a Recurring Order (not among the saved cards)", { name: "Boolean" })
    ]
  },
  {
    key: CUSTOMER_TYPE_KEY,
    name: { en: "Pay.com customer" },
    resourceTypeIds: ["customer"],
    fieldDefinitions: [field(CUSTOMER_REFERENCE_FIELD, "Pay.com customer reference")]
  }
];
var STATE_DRAFTS = [
  { key: REVIEW_STATE, type: "PaymentState", initial: false, name: { en: "Pay.com: review" }, transitions: [] },
  { key: REVIEW_ACCEPTED_STATE, type: "PaymentState", initial: false, name: { en: "Pay.com: review accepted" } },
  { key: REVIEW_DENIED_STATE, type: "PaymentState", initial: false, name: { en: "Pay.com: review denied" } }
];
async function ensureTypes(ct) {
  for (const draft of TYPE_DRAFTS) {
    const existing = await ct.getByKey("types", draft.key);
    if (existing === null) {
      await ct.create("types", draft);
      continue;
    }
    const missing = draft.fieldDefinitions.filter((def) => !existing.fieldDefinitions.some((have) => have.name === def.name));
    if (missing.length > 0) {
      await ct.updateByKey("types", draft.key, existing.version, missing.map((fieldDefinition) => ({ action: "addFieldDefinition", fieldDefinition })));
    }
  }
  for (const draft of STATE_DRAFTS) {
    if (await ct.getByKey("states", draft.key) === null) {
      const { transitions: _none, ...rest } = draft;
      await ct.create("states", rest);
    }
  }
  const review = await ct.getByKey("states", REVIEW_STATE);
  if (review && (review.transitions ?? []).length === 0) {
    await ct.updateByKey("states", REVIEW_STATE, review.version, [
      { action: "setTransitions", transitions: [{ typeId: "state", key: REVIEW_ACCEPTED_STATE }, { typeId: "state", key: REVIEW_DENIED_STATE }] }
    ]);
  }
}

// src/connector/payments.ts
var TO_ORDER_STATE = {
  pending: OrderState.PENDING,
  processing: OrderState.PROCESSING,
  authorized: OrderState.AUTHORIZED,
  paid: OrderState.PAID,
  review: OrderState.ON_HOLD,
  failed: OrderState.FAILED,
  cancelled: OrderState.CANCELLED,
  refunded: OrderState.REFUNDED
};

// src/connector/connect-flow.ts
var PENDING_MS = 15 * 6e4;
var REPLACED_SECRET_KEPT_MS = 24 * 60 * 6e4;

// src/connector/account-methods.ts
var RETRY_MS = 5 * 6e4;
var DAY_MS = 24 * 60 * 6e4;

// src/connector/saved-cards.ts
var SYNC_MS = 10 * 6e4;

// src/connector/add-card.ts
var SETUP_MS = SessionLifetime.MINUTES * 6e4;

// src/connector/express.ts
var TYPE_CACHE_MS = 5 * 6e4;

// src/connector/reconciler.ts
var DAY = 24 * 60 * 6e4;
var RUN_MS = 4 * 6e4;
var UNSENT_MS = 10 * 6e4;

// src/connector/webhooks.ts
var FAILURE_DELAY_MS = 10 * 6e4;
var DEDUPE_MS = 3 * 24 * 60 * 6e4;
var WEBHOOK_EVENT_TYPES = [...ORDER_PAYMENT_TYPES, ...REFUND_TYPES];

// src/connector/deploy.ts
async function postDeployService(ct) {
  await ensureTypes(ct);
}

// src/connector/http/node.ts
var MAX_BODY = 1024 * 1024;

// src/service/post-deploy.ts
postDeployService(new CommercetoolsClient(loadConfig(process.env).ct)).catch((error) => {
  process.stderr.write(`Post-deploy failed: ${error instanceof Error ? error.message : "unknown error"}
`);
  process.exitCode = 1;
});
