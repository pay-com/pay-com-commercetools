// src/connector/apple-pay.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// src/core/model/json.ts
function isJson(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(data, key) {
  const value = data[key];
  return typeof value === "string" && value !== "" ? value : typeof value === "number" ? String(value) : null;
}
function obj(data, key) {
  const value = data[key];
  return isJson(value) ? value : {};
}

// src/core/model/saved-payment-method.ts
function text(data, key) {
  const value = data[key];
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}
function build(id, type, card) {
  if (!/^pm_[a-z0-9_]+$/i.test(id)) {
    return null;
  }
  const month = text(card, "exp_month");
  const year = text(card, "exp_year");
  const wallet = isJson(card["wallet"]) ? text(card["wallet"], "type") : "";
  return {
    id,
    type,
    brand: text(card, "brand").toLowerCase(),
    last4: text(card, "last4"),
    expMonth: /^\d{1,2}$/.test(month) ? month.padStart(2, "0") : month,
    expYear: /^\d{2}$/.test(year) ? `20${year}` : year,
    wallet: wallet !== "" ? wallet : null
  };
}
function savedMethodFromDetails(id, details) {
  return build(id, text(details, "type") || "card", isJson(details["card"]) ? details["card"] : {});
}
function savedMethodFromPaymentMethod(paymentMethod) {
  return build(text(paymentMethod, "id"), text(paymentMethod, "type"), isJson(paymentMethod["card"]) ? paymentMethod["card"] : {});
}

// src/core/model/payment-session.ts
var STATUS_UNKNOWN = "";
function paymentSessionFromJson(data) {
  for (const field2 of ["id", "amount", "currency"]) {
    if (data[field2] === void 0 || data[field2] === null) {
      throw new TypeError(`Payment session response is missing "${field2}".`);
    }
  }
  return {
    id: String(data["id"]),
    status: str(data, "status") ?? STATUS_UNKNOWN,
    amount: Math.trunc(Number(data["amount"])),
    currency: String(data["currency"]).toLowerCase(),
    capture: data["capture"] === void 0 || Boolean(data["capture"]),
    reference: str(data, "reference"),
    metadata: obj(data, "metadata"),
    chargeId: str(data, "charge"),
    holdId: str(data, "hold"),
    clientSecret: str(data, "client_secret"),
    paymentMethodId: str(data, "payment_method"),
    customerReferenceId: str(data, "customer_reference_id"),
    failureCode: str(data, "failure_code"),
    // The API sends failure_message; its docs call it failure_reason.
    failureReason: str(data, "failure_message") ?? str(data, "failure_reason"),
    raw: data
  };
}
function sessionPaymentId(session) {
  return session.chargeId ?? session.holdId;
}
function sessionHasFailed(session) {
  return session.status === "failed" || session.status === "completed" && sessionPaymentId(session) === null && (session.failureCode !== null || session.failureReason !== null);
}
function sessionExpiredUnused(session) {
  return session.status === "failed" && session.paymentMethodId === null;
}
function sessionSavedMethod(session) {
  const details = isJson(session.raw["payment_method_details"]) ? session.raw["payment_method_details"] : {};
  if (session.paymentMethodId === null || !details["setup_future_usage"]) {
    return null;
  }
  return savedMethodFromDetails(session.paymentMethodId, details);
}

// src/core/model/setup-session.ts
function setupSessionFromJson(data) {
  if (data["id"] === void 0 || data["id"] === null) {
    throw new TypeError('Setup session response is missing "id".');
  }
  return {
    id: String(data["id"]),
    status: str(data, "status") ?? "open",
    customerReferenceId: str(data, "customer_reference_id"),
    clientSecret: str(data, "client_secret"),
    paymentMethodId: str(data, "payment_method"),
    metadata: obj(data, "metadata"),
    // The API sends failure_message; its docs call it failure_reason.
    failureReason: str(data, "failure_message") ?? str(data, "failure_reason"),
    raw: data
  };
}
function setupSavedMethod(session) {
  if (session.status !== "completed" || session.paymentMethodId === null) {
    return null;
  }
  const details = isJson(session.raw["payment_method_details"]) ? session.raw["payment_method_details"] : {};
  return savedMethodFromDetails(session.paymentMethodId, details);
}

// src/core/checkout/contact-details.ts
var FIELDS = ["billing_details", "shipping"];
var MIN_PHONE_DIGITS = 5;
var ALIASES = { UK: "GB", EL: "GR", IC: "ES", EA: "ES", AC: "SH", TA: "SH" };
var COUNTRIES = new Set(
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(" ")
);
function phone(typed) {
  let number = typed.trim().replace(/(?:;?\s*(?:extension|ext|x)[\s.:=]*|#\s*)\d+\s*$/i, "");
  const international = /^[^0-9+]*\+/.test(number);
  if (international) {
    number = number.replace(/\(\s*0\s*\)/g, "");
  }
  const digits = number.replace(/[^0-9]/g, "");
  return digits.length >= MIN_PHONE_DIGITS ? `${international ? "+" : ""}${digits}` : null;
}
function country(code) {
  const upper = code.trim().toUpperCase();
  const iso = ALIASES[upper] ?? upper;
  return COUNTRIES.has(iso) ? iso : null;
}
function contact(fields) {
  const clean2 = {};
  for (const [key, value] of Object.entries(fields)) {
    let sent = value;
    if (isJson(value)) {
      const nested = contact(value);
      sent = Object.keys(nested).length > 0 ? nested : null;
    } else if (typeof value === "string") {
      const text4 = value.trim();
      sent = key === "phone" ? phone(text4) : key === "country" ? country(text4) : text4;
    }
    if (sent !== null && sent !== void 0 && sent !== "") {
      clean2[key] = sent;
    }
  }
  return clean2;
}
function clean(params) {
  const cleaned = { ...params };
  for (const field2 of FIELDS) {
    if (field2 in cleaned) {
      const value = isJson(cleaned[field2]) ? contact(cleaned[field2]) : {};
      if (Object.keys(value).length > 0) {
        cleaned[field2] = value;
      } else {
        delete cleaned[field2];
      }
    }
  }
  return cleaned;
}
function has(params) {
  return FIELDS.some((field2) => field2 in params);
}
function without(params) {
  return Object.fromEntries(Object.entries(params).filter(([field2]) => !FIELDS.includes(field2)));
}
var ContactDetails = { clean, has, without, phone, country };

// src/core/checkout/payment-methods.ts
var CARD = "card";
var APPLE_PAY = "applepay";
var GOOGLE_PAY = "googlepay";
var WALLETS = [APPLE_PAY, GOOGLE_PAY];
var OTHER = "other";
var PAYMENT_METHOD_NAMES = {
  card: "Card",
  applepay: "Apple Pay",
  googlepay: "Google Pay",
  paypal: "PayPal",
  paypal_bnpl: "PayPal Pay Later",
  venmo: "Venmo",
  amazon_pay: "Amazon Pay",
  cashapp: "Cash App Pay",
  revolut: "Revolut Pay",
  alipay: "Alipay",
  klarna: "Klarna",
  afterpay: "Afterpay",
  clearpay: "Clearpay",
  zip: "Zip",
  skrill: "Skrill",
  neteller: "Neteller",
  paysafecard: "paysafecard",
  crypto: "Crypto",
  vyne: "Vyne",
  aircash: "Aircash",
  abon: "Abon",
  blik: "BLIK",
  bancontact: "Bancontact",
  interac: "Interac",
  jeton: "Jeton",
  fonix: "Fonix",
  trustly: "Trustly",
  mobile: "Pay by mobile",
  bank_account: "Bank account",
  us_bank_account: "US bank account",
  au_bank_account: "Australian bank account",
  pay_by_bank: "Pay by bank",
  giropay: "giropay",
  okto_cash: "OKTO Cash",
  okto_wallet: "OKTO Wallet",
  eps: "EPS",
  neosurf: "Neosurf",
  paynearme: "PayNearMe",
  aeropay: "Aeropay",
  mybank: "MyBank",
  bancomatpay: "Bancomat Pay",
  satispay: "Satispay",
  kakao_pay: "Kakao Pay",
  naver_pay: "Naver Pay",
  volt: "Volt",
  upi: "UPI",
  bizum: "Bizum",
  pix: "Pix",
  other: "Other payment methods"
};
function isMethodType(type) {
  return typeof type === "string" && /^[a-z0-9_]{1,40}$/.test(type);
}
function isWallet(type) {
  return WALLETS.includes(type);
}
function methodName(type) {
  return PAYMENT_METHOD_NAMES[type] ?? type.replace(/_/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}
function optionTypes(types) {
  const options = /* @__PURE__ */ new Set();
  for (const type of types) {
    if (isMethodType(type) && type !== CARD && type !== OTHER) {
      options.add(type);
    }
  }
  return [...options];
}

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

// src/core/checkout/session-release.ts
var SessionRelease = {
  /**
   * Nothing was paid on it, and no payment can start: blocked, failed, expired or unknown to
   * Pay.com. One the shopper left unfinished at their bank or wallet could still arrive, rarely:
   * pass the session id of every webhook to Finalizer.finalize(), which takes the payment or gives
   * it back.
   */
  RELEASED: "released",
  /**
   * A bank payment on it is waiting for its funds, which can take days. The session still reads
   * "open". Keep it and the order; never let the shopper pay again meanwhile.
   */
  IN_PROGRESS: "in_progress",
  /** It took a payment: finalize its order. */
  COMPLETED: "completed"
};

// src/core/api/http.ts
var TransportError = class extends Error {
  constructor(message2) {
    super(message2);
    this.name = "TransportError";
  }
};
function fetchTransport(fetchImpl = fetch) {
  return {
    async send(request) {
      try {
        const response = await fetchImpl(request.url, {
          method: request.method,
          headers: request.headers,
          ...request.body !== void 0 && { body: request.body },
          signal: AbortSignal.timeout(request.timeoutMs)
        });
        return { status: response.status, body: await response.text() };
      } catch (error) {
        throw new TransportError(error instanceof Error && error.name === "TimeoutError" ? "Pay.com did not answer in time." : "Pay.com could not be reached.");
      }
    }
  };
}

// src/core/api/errors.ts
var ApiError = class extends Error {
  constructor(httpStatus, errorType, errorCode2, message2, error = {}) {
    super(message2);
    this.httpStatus = httpStatus;
    this.errorType = errorType;
    this.errorCode = errorCode2;
    this.error = error;
    this.name = "ApiError";
  }
  /** The charge a declined POST /charges created (error.charge). */
  chargeId() {
    const charge = this.error["charge"];
    return typeof charge === "string" && charge !== "" ? charge : null;
  }
  /** The error's details list, for example the failed domain checks of payment_method_domains/register. */
  details() {
    const details = this.error["details"];
    return Array.isArray(details) ? details.filter((d) => !!d && typeof d === "object") : [];
  }
  declineCode() {
    const code = this.error["decline_code"];
    return typeof code === "string" && code !== "" ? code : null;
  }
  /** PATCH on a session is refused while a payment on it is being processed. */
  isTransactionInFlight() {
    return this.errorCode === "transaction_in_flight";
  }
  /** Blocking a session that already produced a payment (or has one past its first step). */
  isSessionAlreadyProcessed() {
    return this.errorCode === "session_already_processed";
  }
  isIdempotencyConflict() {
    return this.httpStatus === 409;
  }
  /**
   * The key was used before with another body: an earlier request reached Pay.com, and what became
   * of it is not in this answer.
   */
  isIdempotencyMismatch() {
    return this.httpStatus === 400 && this.errorType === "idempotency_error";
  }
  isRetryable() {
    return this.httpStatus === 409 || this.httpStatus === 429 || this.httpStatus >= 500;
  }
  /**
   * Whether the same request may still succeed with the same idempotency key. Pay.com answers a key
   * it already answered with that first answer, for 24 hours: after any other error, a repeat needs
   * a new key (PaymentActions).
   */
  isSameKeyRetryable() {
    return [409, 429, 502, 503, 504].includes(this.httpStatus) && !this.isSessionAlreadyProcessed();
  }
  /** The API refused the billing or shipping details themselves. */
  isAboutContactDetails() {
    return this.httpStatus === 400 && /billing_details|shipping/.test(this.message);
  }
};
var UnknownOutcomeError = class extends TransportError {
  constructor(after) {
    super("Pay.com could not confirm whether this went through. Check the payment in the Pay.com dashboard before trying again.");
    this.after = after;
    this.name = "UnknownOutcomeError";
  }
};

// src/core/api/client.ts
var TIMEOUT_MS = 3e4;
var RELEASE_CHECKS = 3;
var PayComClient = class _PayComClient {
  constructor(transport, apiKey, baseUrl, userAgent, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
    this.transport = transport;
    this.apiKey = apiKey;
    this.userAgent = userAgent;
    this.sleep = sleep;
    if (apiKey === "") {
      throw new RangeError("The Pay.com API key is empty.");
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }
  baseUrl;
  static forStack(transport, apiKey, stack, environment, userAgent) {
    return new _PayComClient(transport, apiKey, stack.apiBaseUrl(environment), userAgent);
  }
  /**
   * POST /sessions/payment. Needs customer_reference_id; amount and currency go together. The
   * session lives for a day (SessionLifetime) unless params has a duration.
   */
  async createPaymentSession(params, idempotencyKey) {
    return paymentSessionFromJson(await this.requestWithContact("POST", "/sessions/payment", { duration: SessionLifetime.MINUTES, ...params }, idempotencyKey));
  }
  /**
   * PATCH /sessions/payment/:id. Throws ApiError.isTransactionInFlight() while a payment is being
   * processed. After the session is processed only reference, metadata and description can change.
   */
  async updatePaymentSession(sessionId, params) {
    return paymentSessionFromJson(await this.requestWithContact("PATCH", `/sessions/payment/${enc(sessionId)}`, params));
  }
  /**
   * A new client secret for a session that is still open; its lifetime starts again. Throws once it
   * is processed or expired, but not when it is blocked.
   */
  async refreshPaymentSession(sessionId) {
    const response = await this.request("POST", `/sessions/payment/${enc(sessionId)}/refresh`, { expiry: SessionLifetime.MINUTES });
    const secret = response["client_secret"];
    if (typeof secret !== "string" || secret === "") {
      throw new ApiError(200, null, null, "Pay.com did not return a client secret.");
    }
    return secret;
  }
  async getPaymentSession(sessionId) {
    return paymentSessionFromJson(await this.request("GET", `/sessions/payment/${enc(sessionId)}`));
  }
  /**
   * POST /sessions/payment/:id/block: no further payment on the session. Throws
   * isSessionAlreadyProcessed() if a payment already went through (or is past its first step).
   */
  async blockPaymentSession(sessionId) {
    return paymentSessionFromJson(await this.request("POST", `/sessions/payment/${enc(sessionId)}/block`, {}));
  }
  /**
   * Makes sure no new payment can start on a session any more, for example before its order gets
   * another session or is cancelled: blocks it, and says when it took a payment first.
   *
   * Blocking doesn't stop a payment that already started. A card the bank is deciding on is done in
   * seconds, so this waits for it. A payment the shopper left at their bank or wallet may never end,
   * and must not keep them from paying another way: the session counts as released. Should that
   * payment arrive after all, its webhook goes to Finalizer.finalize() with this session's id.
   *
   * Throws when Pay.com can't say: treat the session as still open.
   */
  async releasePaymentSession(sessionId) {
    let blocked;
    try {
      blocked = await this.blockPaymentSession(sessionId);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        throw error;
      }
      if (error.isTransactionInFlight()) {
        return SessionRelease.IN_PROGRESS;
      }
      if (error.httpStatus === 404) {
        return SessionRelease.RELEASED;
      }
      if (!error.isSessionAlreadyProcessed()) {
        throw error;
      }
      return await this.releaseOf(sessionId) ?? SessionRelease.IN_PROGRESS;
    }
    return this.afterBlocking(blocked);
  }
  /** What a session that was just blocked still has running. */
  async afterBlocking(session) {
    try {
      await this.updatePaymentSession(session.id, { amount: session.amount, currency: session.currency });
      return SessionRelease.RELEASED;
    } catch (error) {
      if (!(error instanceof ApiError) || error.httpStatus !== 400) {
        throw error;
      }
      if (!error.isTransactionInFlight()) {
        return await this.releaseOf(session.id) ?? SessionRelease.IN_PROGRESS;
      }
    }
    for (let check = 1; check <= RELEASE_CHECKS; check++) {
      await this.sleep(1e3);
      const release = await this.releaseOf(session.id);
      if (release !== null) {
        return release;
      }
    }
    return SessionRelease.RELEASED;
  }
  /** What a session that was blocked or processed came to; null for one that still reads open. */
  async releaseOf(sessionId) {
    let session;
    try {
      session = await this.getPaymentSession(sessionId);
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 404) {
        return SessionRelease.RELEASED;
      }
      throw error;
    }
    if (sessionHasFailed(session) || await this.awaitsPartialApproval(session)) {
      return SessionRelease.RELEASED;
    }
    return ["open", STATUS_UNKNOWN].includes(session.status) ? null : SessionRelease.COMPLETED;
  }
  /** Part of the amount was approved, and the shopper hasn't said yet whether they take it. */
  async awaitsPartialApproval(session) {
    if (session.status !== "completed_partially" || sessionPaymentId(session) === null) {
      return false;
    }
    const payment = session.chargeId !== null ? await this.getCharge(session.chargeId) : await this.getHold(session.holdId);
    return ["requires_authentication", "requires_confirmation"].includes(String(payment["status"] ?? ""));
  }
  /**
   * Whether a payment on an open session is being processed (a bank payment waiting for its funds
   * reads "open" for days), without changing the session: Pay.com refuses a new total once one is.
   * For the return page, to tell "we are waiting for your bank" from "you haven't paid yet".
   *
   * It answers for this moment only. An unfinished bank confirmation of a card reads the same until
   * the session ends, so before refusing the shopper another payment ask releasePaymentSession().
   * And no answer tells of a payment made at a wallet's or bank's own site that Pay.com hasn't heard
   * of yet: ask the shopper not to pay again if they just did.
   */
  async isPaymentInProgress(session) {
    if (session.status !== "open") {
      return false;
    }
    try {
      await this.updatePaymentSession(session.id, { amount: session.amount, currency: session.currency });
      return false;
    } catch (error) {
      if (!(error instanceof ApiError)) {
        throw error;
      }
      if (error.isTransactionInFlight()) {
        return true;
      }
      if (error.httpStatus !== 400) {
        throw error;
      }
    }
    return (await this.getPaymentSession(session.id)).status === "open";
  }
  getCharge(chargeId) {
    return this.request("GET", `/charges/${enc(chargeId)}`);
  }
  /** POST /charges: with payment_method, customer_reference_id and off_session, a merchant-initiated charge. */
  createCharge(params, idempotencyKey) {
    return this.request("POST", "/charges", ContactDetails.clean(params), idempotencyKey);
  }
  /**
   * GET /charges/reference/:reference. Throws ApiError: 404 when no charge has it, 400 for an account
   * without unique references (the default), which can't look a charge up this way.
   */
  getChargeByReference(reference) {
    return this.request("GET", `/charges/reference/${enc(reference)}`);
  }
  getHold(holdId) {
    return this.request("GET", `/holds/${enc(holdId)}`);
  }
  /** A capture is a new charge (chrg_…); the session keeps the hold. null captures it all. */
  captureHold(holdId, amount, idempotencyKey) {
    return this.request("POST", `/holds/${enc(holdId)}/capture`, amount === null ? {} : { amount_to_capture: amount }, idempotencyKey);
  }
  cancelHold(holdId, idempotencyKey) {
    return this.request("POST", `/holds/${enc(holdId)}/cancel`, {}, idempotencyKey);
  }
  /**
   * null refunds the whole charge. Use PaymentActions.refund(), which can be tried again. The
   * refund's status is "succeeded", or "pending" when it can still fail (refund.failed); a refusal
   * throws.
   */
  createRefund(chargeId, amount, reference, idempotencyKey, metadata = {}) {
    const body = { charge: chargeId };
    if (amount !== null) {
      body["amount_to_refund"] = amount;
    }
    if (reference !== null) {
      body["reference"] = reference;
    }
    if (Object.keys(metadata).length > 0) {
      body["metadata"] = metadata;
    }
    return this.request("POST", "/refunds", body, idempotencyKey);
  }
  getRefund(refundId) {
    return this.request("GET", `/refunds/${enc(refundId)}`);
  }
  async createSetupSession(params, idempotencyKey) {
    return setupSessionFromJson(await this.requestWithContact("POST", "/sessions/setup", { duration: SessionLifetime.MINUTES, ...params }, idempotencyKey));
  }
  async getSetupSession(sessionId) {
    return setupSessionFromJson(await this.request("GET", `/sessions/setup/${enc(sessionId)}`));
  }
  /** GET /customers/:reference_id/payment_methods. Empty when Pay.com has no such customer yet. */
  async listCustomerPaymentMethods(customerReferenceId) {
    let response;
    try {
      response = await this.requestAny("GET", `/customers/${enc(customerReferenceId)}/payment_methods`);
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 404) {
        return [];
      }
      throw error;
    }
    const items = Array.isArray(response) ? response : isJson(response) && Array.isArray(response["data"]) ? response["data"] : [];
    return items.filter(isJson);
  }
  getPaymentMethod(paymentMethodId) {
    return this.request("GET", `/payment_methods/${enc(paymentMethodId)}`);
  }
  /** DELETE /payment_methods/:id. Answers 204. */
  async deletePaymentMethod(paymentMethodId, idempotencyKey) {
    await this.request("DELETE", `/payment_methods/${enc(paymentMethodId)}`, void 0, idempotencyKey);
  }
  async listPaymentMethodDomains() {
    const response = await this.request("GET", "/payment_method_domains");
    const names = response["domain_names"];
    return Array.isArray(names) ? names.filter((name) => typeof name === "string") : [];
  }
  /** Pay.com has Apple fetch the association file from each domain; a failed check is 400 with details(). */
  async registerPaymentMethodDomains(domainNames, idempotencyKey) {
    await this.request("POST", "/payment_method_domains/register", { domain_names: domainNames }, idempotencyKey);
  }
  /** The endpoint's signing secret is in this response only. */
  async createWebhookEndpoint(url, eventTypes, name, idempotencyKey) {
    const response = await this.request("POST", "/webhook_endpoints", { url, event_types: [...eventTypes], name }, idempotencyKey);
    const id = typeof response["id"] === "string" ? response["id"] : "";
    const secret = typeof response["secret"] === "string" ? response["secret"] : "";
    if (id === "" || secret === "") {
      throw new ApiError(200, null, null, "Pay.com did not return the webhook endpoint and its secret.");
    }
    return { id, secret };
  }
  async deleteWebhookEndpoint(webhookEndpointId, idempotencyKey) {
    await this.request("DELETE", `/webhook_endpoints/${enc(webhookEndpointId)}`, void 0, idempotencyKey);
  }
  /** The account's default payment methods; also the cheapest call that proves a key works. */
  paymentMethodOptions() {
    return this.request("GET", "/merchants/current/payment_method_options");
  }
  /**
   * The payment method types this account's sessions offer when the plugin names none
   * (commerce-core's Client::paymentMethodTypes()): the account defaults' `types` without their
   * `disabled_payment_methods_types`, then the default configuration set's
   * (GET /configuration_sets/default/payment_methods), which a configuration rule can switch a
   * session to. 403 or 404 there means there is none. In that order, each type once. Sessions
   * add Apple Pay and Google Pay when the account has them set up, listed here or not.
   */
  async paymentMethodTypes() {
    const options = await this.paymentMethodOptions();
    const disabled = methodTypes(options["disabled_payment_methods_types"]);
    const types = methodTypes(options["types"] ?? ["card"]).filter((type) => !disabled.includes(type));
    let set = [];
    try {
      set = await this.requestAny("GET", "/configuration_sets/default/payment_methods");
    } catch (error) {
      if (!(error instanceof ApiError) || ![403, 404].includes(error.httpStatus)) {
        throw error;
      }
    }
    return [.../* @__PURE__ */ new Set([...types, ...methodTypes(set).filter((type) => !disabled.includes(type))])];
  }
  /**
   * A request whose billing or shipping details never stop it: they are cleaned, and left out if
   * Pay.com refuses them anyway. A refused request took nothing, so another key is safe.
   */
  async requestWithContact(method, path, params, idempotencyKey) {
    const body = ContactDetails.clean(params);
    try {
      return await this.request(method, path, body, idempotencyKey);
    } catch (error) {
      if (!ContactDetails.has(body) || !(error instanceof ApiError) || !error.isAboutContactDetails()) {
        throw error;
      }
    }
    return this.request(method, path, ContactDetails.without(body), idempotencyKey === void 0 ? void 0 : `${idempotencyKey}-no-contact`);
  }
  async request(method, path, body, idempotencyKey) {
    const response = await this.requestAny(method, path, body, idempotencyKey);
    if (response === null) {
      return {};
    }
    if (!isJson(response)) {
      throw new ApiError(200, null, null, "Pay.com returned a response that is not a JSON object.");
    }
    return response;
  }
  async requestAny(method, path, body, idempotencyKey) {
    const headers = {
      Accept: "application/json",
      // Basic auth: the key is the password, and a key for one workspace has no username.
      authorization: `Basic ${Buffer.from(`:${this.apiKey}`).toString("base64")}`,
      "User-Agent": this.userAgent
    };
    if (body !== void 0) {
      headers["Content-Type"] = "application/json";
    }
    if (idempotencyKey !== void 0) {
      headers["idempotency-key"] = idempotencyKey;
    }
    const response = await this.transport.send({
      method,
      url: this.baseUrl + path,
      headers,
      ...body !== void 0 && { body: JSON.stringify(body) },
      timeoutMs: TIMEOUT_MS
    });
    if (response.status < 400 && response.body.trim() === "") {
      return null;
    }
    let decoded = null;
    try {
      decoded = JSON.parse(response.body);
    } catch {
      decoded = null;
    }
    if (response.status >= 400) {
      const error = errorOf(decoded);
      throw new ApiError(
        response.status,
        typeof error["type"] === "string" ? error["type"] : null,
        typeof error["code"] === "string" ? error["code"] : null,
        typeof error["message"] === "string" ? error["message"] : `Pay.com returned HTTP ${response.status}.`,
        error
      );
    }
    if (decoded === null) {
      throw new ApiError(response.status, null, null, "Pay.com returned a response that is not JSON.");
    }
    return decoded;
  }
};
function enc(value) {
  return encodeURIComponent(value);
}
function errorOf(decoded) {
  if (!isJson(decoded)) {
    return {};
  }
  const error = decoded["error"];
  if (isJson(error)) {
    return error;
  }
  if (typeof error === "string" && error !== "" && decoded["message"] === void 0) {
    return { message: error };
  }
  return typeof decoded["message"] === "string" ? decoded : {};
}
function methodTypes(list) {
  return Array.isArray(list) ? [...new Set(list.filter(isMethodType))] : [];
}

// src/core/api/no-key-reason.ts
function noKeyReason(active, keys) {
  const sandbox = active === "sandbox";
  if (sandbox ? keys.sandbox : keys.live) {
    return null;
  }
  if (sandbox ? !keys.live : !keys.sandbox) {
    return "not_connected";
  }
  return sandbox ? "no_sandbox_key" : "no_live_key";
}
function noKeyMessage(reason, words = {}) {
  const setting = words.environmentSetting;
  const picks = (environment) => setting ? `${setting} is ${environment}` : `Sandbox mode is ${environment === "sandbox" ? "on" : "off"}`;
  const pick2 = (environment) => setting ? `set ${setting} to ${environment}` : `turn ${environment === "sandbox" ? "on" : "off"} Sandbox mode`;
  const key = (environment) => words.keys?.[environment] ?? `a ${environment} API key`;
  if (words.connect === false) {
    switch (reason) {
      case "no_sandbox_key":
        return `${picks("sandbox")}, but only a live API key is saved. Enter ${key("sandbox")}, or ${pick2("live")}.`;
      case "no_live_key":
        return `${picks("live")}, but only a sandbox API key is saved. Enter ${key("live")}, or ${pick2("sandbox")}.`;
      default:
        return words.keys && words.environment ? `Enter ${words.keys[words.environment]} first.` : "Enter your Pay.com API key first.";
    }
  }
  switch (reason) {
    case "no_sandbox_key":
      return `${picks("sandbox")}, but only your production workspace is connected. Connect again and pick a sandbox, or ${pick2("live")}.`;
    case "no_live_key":
      return `${picks("live")}, but only your sandbox is connected. Connect again and pick your production workspace, or ${pick2("sandbox")}.`;
    default:
      return "Connect Pay.com first.";
  }
}

// src/core/api/payment-actions.ts
var REFUND_KEY = "refund_key";
var PaymentActions = class _PaymentActions {
  constructor(client, now = () => Date.now()) {
    this.client = client;
    this.now = now;
  }
  static REFUND_KEY = REFUND_KEY;
  /**
   * null refunds the whole charge. key: one per refund, so a second refund of the same amount needs
   * another. Returns the refund; see isPending(): the money may not have moved yet.
   */
  async refund(chargeId, amount, reference, key, metadata = {}) {
    const earlier = await this.refundsWith(chargeId, key);
    const made = earlier.find((refund) => !_PaymentActions.isFailed(refund));
    if (made) {
      return made;
    }
    const marked = { ...metadata, [REFUND_KEY]: key };
    return this.run(
      // The key's own answer still says "pending" for a refund that failed later.
      earlier.length > 0 ? `${key}-after-${earlier.length}` : key,
      async (sent) => accepted(await this.client.createRefund(chargeId, amount, reference, sent, marked)),
      () => this.findRefund(chargeId, key)
    );
  }
  /**
   * Captures a hold once: called again for the same amount, it returns that capture. null captures
   * the whole hold. Returns the capture's charge.
   */
  async capture(holdId, amount, key) {
    const earlier = captureOf(await this.client.getHold(holdId), amount);
    if (earlier !== null) {
      return earlier;
    }
    return this.run(
      key,
      async (sent) => accepted(await this.client.captureHold(holdId, amount, sent)),
      async () => captureOf(await this.client.getHold(holdId), amount)
    );
  }
  /**
   * Returns the hold, cancelled. Throws ApiError also when Pay.com answers with a hold that still
   * stands: the provider refused to release it.
   */
  cancel(holdId, key) {
    return this.run(
      key,
      async (sent) => {
        const hold = await this.client.cancelHold(holdId, sent);
        if (!isCancelled(hold)) {
          throw new ApiError(400, null, null, "The authorization could not be cancelled.");
        }
        return hold;
      },
      async () => {
        const hold = await this.client.getHold(holdId);
        return isCancelled(hold) ? hold : null;
      },
      true
    );
  }
  /**
   * The refund an earlier refund() with this key made, or null. After a lost answer, a caller that
   * won't send the refund again uses it to learn what became of it.
   */
  async findRefund(chargeId, key) {
    return (await this.refundsWith(chargeId, key)).find((refund) => !_PaymentActions.isFailed(refund)) ?? null;
  }
  /**
   * The refunds refund() made with this key, those that failed too. Pay.com leaves out one that
   * ended in an error at the provider.
   */
  async refundsWith(chargeId, key) {
    return listed((await this.client.getCharge(chargeId))["refunds"]).filter((refund) => metadataOf(refund, REFUND_KEY) === key);
  }
  /** Pay.com accepted the refund, but it hasn't gone through yet: it can still fail (refund.failed). */
  static isPending(refund) {
    return refund["status"] === "pending";
  }
  static isFailed(refund) {
    return refund["status"] === "failed" || refund["status"] === "blocked";
  }
  /** harmless: doing it twice moves no money twice. */
  async run(key, send, done, harmless = false) {
    try {
      return await send(key);
    } catch (error) {
      if (!(error instanceof ApiError) || error.isSameKeyRetryable()) {
        throw error;
      }
      const result2 = await done();
      if (result2 !== null) {
        return result2;
      }
      if (!harmless && mayBeDone(error)) {
        throw new UnknownOutcomeError(error);
      }
    }
    const hour = new Date(this.now()).toISOString().slice(0, 13).replace(/\D/g, "");
    try {
      return await send(`${key}-${hour}`);
    } catch (error) {
      if (!(error instanceof ApiError) || harmless || !mayBeDone(error)) {
        throw error;
      }
      const result2 = await done();
      if (result2 !== null) {
        return result2;
      }
      throw new UnknownOutcomeError(error);
    }
  }
};
function mayBeDone(error) {
  return error.isIdempotencyMismatch() || error.httpStatus >= 500 && !error.isSameKeyRetryable();
}
function accepted(result2) {
  if (PaymentActions.isFailed(result2)) {
    const message2 = result2["failure_message"];
    throw new ApiError(400, null, null, typeof message2 === "string" && message2 !== "" ? message2 : "It was refused.");
  }
  return result2;
}
function isCancelled(hold) {
  return Boolean(hold["canceled"]) || hold["status"] === "canceled";
}
function captureOf(hold, amount) {
  if (hold["status"] !== "succeeded") {
    return null;
  }
  const wanted = amount ?? (typeof hold["amount"] === "number" ? hold["amount"] : null);
  return listed(hold["charges"]).find(
    (charge) => ["succeeded", "pending"].includes(String(charge["status"] ?? "succeeded")) && (wanted === null || typeof charge["amount"] !== "number" || charge["amount"] === wanted)
  ) ?? null;
}
function listed(list) {
  return isJson(list) && Array.isArray(list["data"]) ? list["data"].filter(isJson) : [];
}
function metadataOf(resource, key) {
  const metadata = isJson(resource["metadata"]) ? resource["metadata"] : {};
  const encoded = isJson(metadata["fields"]) && isJson(metadata["fields"][key]) ? metadata["fields"][key] : {};
  const value = metadata[key] ?? encoded["stringValue"] ?? encoded["string_value"];
  return typeof value === "string" || typeof value === "number" ? String(value) : null;
}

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

// src/core/connect/connect.ts
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
var CONNECT_CLIENT_ID = "pay-com-commerce-plugins";
var CONNECT_SCOPE = "plugin_connection:create";
var ACR_TWO_FACTOR = "urn:pay:acr:2";
var MAX_AGE_SECONDS = 300;
var TIMEOUT_MS2 = 2e4;
var ConnectError = class extends Error {
  constructor(reason, message2, httpStatus = 0) {
    super(message2);
    this.reason = reason;
    this.httpStatus = httpStatus;
    this.name = "ConnectError";
  }
  isUnauthorized() {
    return this.httpStatus === 401 || this.httpStatus === 403;
  }
};
var ConnectEndpoints = class {
  issuer;
  constructor(issuer) {
    const trimmed = issuer.replace(/\/+$/, "");
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocalHost(url.hostname))) {
      throw new RangeError("The Pay.com sign-in address must use https.");
    }
    this.issuer = trimmed;
  }
  parUrl() {
    return `${this.issuer}/oauth2/par`;
  }
  authorizeUrl() {
    return `${this.issuer}/oauth2/authorize`;
  }
  tokenUrl() {
    return `${this.issuer}/oauth2/token`;
  }
  connectionsUrl() {
    return `${this.issuer}/v1/plugin-connections`;
  }
};
function isLocalHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost") || host.endsWith(".test");
}
function connectRequest(request) {
  const environments = [...new Set(request.environments)];
  if (environments.length === 0 || environments.some((env) => !isEnvironment(env))) {
    throw new RangeError("Connect live, sandbox or both.");
  }
  const site = new URL(request.siteUrl);
  const redirect2 = new URL(request.redirectUri);
  if (site.origin !== redirect2.origin) {
    throw new RangeError("The return address must be on the shop's own site.");
  }
  const sitePath = site.pathname.replace(/\/+$/, "") + "/";
  if (!(redirect2.pathname.replace(/\/+$/, "") + "/").startsWith(sitePath)) {
    throw new RangeError("The return address must be under the shop's address.");
  }
  if (site.search !== "" || site.hash !== "") {
    throw new RangeError("The shop's address can't have a query or fragment.");
  }
  return { ...request, environments };
}
function connectionFromJson(data) {
  const merchant = isJson(data["merchant"]) ? data["merchant"] : {};
  const id = text2(data, "id");
  const merchantId = text2(merchant, "id");
  const environment = text2(data, "environment");
  if (id === null || merchantId === null || environment === null || !isEnvironment(environment)) {
    throw new ConnectError("invalid_response", "Pay.com sent an unexpected answer. Please try again.");
  }
  const apiBaseUrl = text2(data, "api_base_url");
  return {
    id,
    merchantId,
    merchantName: text2(merchant, "name") ?? merchantId,
    environment,
    apiBaseUrl: apiBaseUrl !== null ? apiBaseUrl.replace(/\/+$/, "") : null,
    apiKey: text2(data, "api_key"),
    status: text2(data, "status") ?? "active",
    scopes: Array.isArray(data["scopes"]) ? data["scopes"].filter((s) => typeof s === "string") : [],
    createdAt: text2(data, "created_at")
  };
}
var Pkce = {
  verifier: () => base64url(randomBytes(32)),
  challenge: (verifier) => base64url(createHash("sha256").update(verifier).digest()),
  state: () => base64url(randomBytes(32))
};
var ConnectClient = class {
  constructor(transport, endpoints, stack, userAgent) {
    this.transport = transport;
    this.endpoints = endpoints;
    this.stack = stack;
    this.userAgent = userAgent;
  }
  async start(input) {
    const request = connectRequest(input);
    const state = Pkce.state();
    const verifier = Pkce.verifier();
    const details = [
      {
        type: "pay_com_plugin_connection",
        platform: request.platform,
        site_url: request.siteUrl,
        environments: request.environments,
        plugin_version: request.pluginVersion
      }
    ];
    const response = await this.send(
      "POST",
      this.endpoints.parUrl(),
      { "Content-Type": "application/x-www-form-urlencoded" },
      form({
        client_id: CONNECT_CLIENT_ID,
        response_type: "code",
        redirect_uri: request.redirectUri,
        scope: CONNECT_SCOPE,
        state,
        code_challenge: Pkce.challenge(verifier),
        code_challenge_method: "S256",
        acr_values: ACR_TWO_FACTOR,
        max_age: String(MAX_AGE_SECONDS),
        authorization_details: JSON.stringify(details)
      }),
      "par_failed"
    );
    const requestUri = response["request_uri"];
    if (typeof requestUri !== "string" || requestUri === "") {
      throw new ConnectError("invalid_response", "Pay.com sent an unexpected answer. Please try again.");
    }
    return {
      pending: { state, codeVerifier: verifier, redirectUri: request.redirectUri, environments: request.environments },
      authorizeUrl: `${this.endpoints.authorizeUrl()}?${form({ client_id: CONNECT_CLIENT_ID, request_uri: requestUri })}`,
      expiresIn: typeof response["expires_in"] === "number" ? response["expires_in"] : 60
    };
  }
  /** Finish from the query the browser came back with (code, state, iss, or error). At least one connection. */
  async complete(pending, returned) {
    const state = returned["state"];
    if (!state || !safeEqual(pending.state, state)) {
      throw new ConnectError("state_mismatch", "This connect link has expired or was already used. Please connect again.");
    }
    const error = returned["error"];
    if (error) {
      throw new ConnectError(
        error === "access_denied" ? "access_denied" : "authorize_error",
        error === "access_denied" ? "Connecting was cancelled in Pay.com." : "Pay.com could not connect the shop. Please try again."
      );
    }
    const issuer = returned["iss"];
    if (!issuer || issuer.replace(/\/+$/, "") !== this.endpoints.issuer) {
      throw new ConnectError("issuer_mismatch", "The answer did not come from Pay.com. Please connect again.");
    }
    const code = returned["code"];
    if (!code) {
      throw new ConnectError("missing_code", "Pay.com did not finish connecting. Please try again.");
    }
    const token2 = await this.send(
      "POST",
      this.endpoints.tokenUrl(),
      { "Content-Type": "application/x-www-form-urlencoded" },
      form({ grant_type: "authorization_code", code, redirect_uri: pending.redirectUri, client_id: CONNECT_CLIENT_ID, code_verifier: pending.codeVerifier }),
      "token_exchange_failed"
    );
    const accessToken = token2["access_token"];
    if (typeof accessToken !== "string" || accessToken === "") {
      throw new ConnectError("invalid_response", "Pay.com sent an unexpected answer. Please try again.");
    }
    const created = await this.send(
      "POST",
      this.endpoints.connectionsUrl(),
      {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        // Pay.com never replays a key: a retry gets 409 and the merchant connects again.
        "idempotency-key": `connect-${createHash("sha256").update(pending.state).digest("hex")}`
      },
      "{}",
      "connection_failed"
    );
    const items = Array.isArray(created["connections"]) ? created["connections"] : [];
    try {
      return this.checkCreated(pending, items);
    } catch (failure) {
      await this.revokeAll(items);
      throw failure;
    }
  }
  /** The connection a key belongs to; also proves the key still works. */
  async current(apiKey) {
    return connectionFromJson(await this.send("GET", `${this.endpoints.connectionsUrl()}/current`, { "x-paycom-api-key": apiKey }, void 0, "lookup_failed"));
  }
  /** Revoke the key. A key that is already gone counts as revoked. */
  async revoke(apiKey) {
    try {
      await this.send("DELETE", `${this.endpoints.connectionsUrl()}/current`, { "x-paycom-api-key": apiKey }, void 0, "revoke_failed");
    } catch (error) {
      if (!(error instanceof ConnectError) || !error.isUnauthorized() && error.httpStatus !== 404) {
        throw error;
      }
    }
  }
  /** Each connection asked for, at most one per environment, with a key, on exactly the stack's API. */
  checkCreated(pending, items) {
    const connections = {};
    for (const item of items) {
      const connection = connectionFromJson(isJson(item) ? item : {});
      if (connection.apiKey === null || connection.apiBaseUrl === null) {
        throw new ConnectError("invalid_response", "Pay.com sent an unexpected answer. Please try again.");
      }
      if (!pending.environments.includes(connection.environment) || connections[connection.environment] !== void 0) {
        throw new ConnectError("environment_mismatch", "Pay.com connected something other than what the shop asked for. Please connect again.");
      }
      if (connection.apiBaseUrl !== this.stack.apiBaseUrl(connection.environment)) {
        throw new ConnectError("unexpected_api", "Pay.com named an API address this plugin doesn't expect. Update the plugin and connect again.");
      }
      connections[connection.environment] = connection;
    }
    if (ENVIRONMENTS.every((env) => connections[env] === void 0)) {
      throw new ConnectError("invalid_response", "Pay.com sent an unexpected answer. Please try again.");
    }
    return connections;
  }
  async revokeAll(items) {
    for (const item of items) {
      const key = isJson(item) ? item["api_key"] : null;
      if (typeof key === "string" && key !== "") {
        try {
          await this.revoke(key);
        } catch {
        }
      }
    }
  }
  async send(method, url, headers, body, reason) {
    let response;
    try {
      response = await this.transport.send({
        method,
        url,
        headers: { ...headers, Accept: "application/json", "User-Agent": this.userAgent },
        ...body !== void 0 && { body },
        timeoutMs: TIMEOUT_MS2
      });
    } catch (error) {
      if (error instanceof TransportError) {
        throw new ConnectError("unreachable", "Could not reach Pay.com. Please try again.");
      }
      throw error;
    }
    let decoded = {};
    if (response.body !== "") {
      try {
        decoded = JSON.parse(response.body);
      } catch {
        decoded = null;
      }
    }
    if (response.status >= 400) {
      const code = errorCode(decoded) ?? reason;
      throw new ConnectError(code, message(code, response.status), response.status);
    }
    if (!isJson(decoded)) {
      throw new ConnectError("invalid_response", "Pay.com sent an unexpected answer. Please try again.", response.status);
    }
    return decoded;
  }
};
function errorCode(decoded) {
  if (!isJson(decoded)) {
    return null;
  }
  for (const key of ["reason", "code", "error"]) {
    const value = decoded[key];
    if (typeof value === "string" && value !== "") {
      return value;
    }
  }
  return null;
}
function message(code, status) {
  switch (code) {
    case "not_allowed":
      return "Your Pay.com user can't connect shops for this merchant. Ask an Owner or Payments admin, or someone who can edit API keys.";
    case "network_policy_required":
      return "Your Pay.com organization only allows API keys limited to certain networks, so the shop can't be connected. Create a key in the Pay.com dashboard and enter it instead.";
    case "connection_exists":
    case "conflict":
      return "This connect was already used. Please connect again.";
    case "rate_limited":
      return "Too many attempts. Wait a minute, then try again.";
  }
  if (status === 429) {
    return "Too many attempts. Wait a minute, then try again.";
  }
  if (status === 401 || status === 403) {
    return "Pay.com refused the request. Please connect again.";
  }
  return "Pay.com could not connect the shop. Please try again.";
}
function text2(data, key) {
  const value = data[key];
  return typeof value === "string" && value !== "" ? value : null;
}
function form(fields) {
  return new URLSearchParams(fields).toString().replace(/\+/g, "%20");
}
function base64url(bytes) {
  return bytes.toString("base64url");
}
function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// src/core/support/logger.ts
var nullLogger = {
  info: () => void 0,
  warning: () => void 0,
  error: () => void 0
};

// src/core/checkout/account-methods.ts
var AccountMethods = class {
  constructor(store, stack, logger = nullLogger, clock = () => Math.floor(Date.now() / 1e3)) {
    this.store = store;
    this.stack = stack;
    this.logger = logger;
    this.clock = clock;
  }
  /** The account's method types in an environment, in Pay.com's order (the card among them), or null when never read. */
  async types(environment) {
    const list = (await this.state()).lists[this.slot(environment)];
    if (!isJson(list) || !Array.isArray(list["types"])) {
      return null;
    }
    return list["types"].filter((type) => typeof type === "string");
  }
  /** When an environment's list was last read, in seconds; 0 when never. */
  async readAt(environment) {
    const list = (await this.state()).lists[this.slot(environment)];
    return isJson(list) && typeof list["at"] === "number" ? list["at"] : 0;
  }
  /** Why the last read of an environment's list failed, or null when it didn't. */
  async lastError(environment) {
    const error = (await this.state()).errors[this.slot(environment)];
    if (!isJson(error) || error["code"] !== "refused" && error["code"] !== "status" && error["code"] !== "unreachable") {
      return null;
    }
    return { code: error["code"], status: typeof error["status"] === "number" ? error["status"] : 0 };
  }
  /** lastError() in words. */
  async lastErrorMessage(environment) {
    const error = await this.lastError(environment);
    if (!error) {
      return null;
    }
    if (error.code === "refused") {
      return "Pay.com refused the API key.";
    }
    return error.code === "unreachable" ? "Could not reach Pay.com." : `Pay.com answered ${error.status}.`;
  }
  /** Every type any environment's list has had on this shop. */
  async known() {
    return (await this.state()).known.filter((type) => typeof type === "string");
  }
  /** Read an environment's list with its key. A failure keeps the list it had. Whether it was read. */
  async refresh(environment, client) {
    const slot = this.slot(environment);
    let types;
    try {
      types = await client.paymentMethodTypes();
    } catch (error) {
      if (error instanceof ApiError) {
        await this.fail(slot, [401, 403].includes(error.httpStatus) ? "refused" : "status", error.httpStatus, environment);
        return false;
      }
      if (error instanceof TransportError) {
        await this.fail(slot, "unreachable", 0, environment);
        return false;
      }
      throw error;
    }
    const state = await this.state();
    state.lists[slot] = { types, at: this.clock() };
    delete state.errors[slot];
    state.known = [.../* @__PURE__ */ new Set([...state.known.filter((type) => typeof type === "string"), ...types])];
    await this.store.save(state);
    return true;
  }
  /** Drop an environment's list, for example when its key is disconnected. Its types stay known. */
  async forget(environment) {
    const state = await this.state();
    const slot = this.slot(environment);
    delete state.lists[slot];
    delete state.errors[slot];
    await this.store.save(state);
  }
  /**
   * The methods that get a payment option of their own, in checkout order: Apple Pay and Google
   * Pay (a session adds them when the account has them set up), then the environment's list, then
   * every type listed before. Never the card's or OTHER.
   */
  async catalog(environment) {
    return optionTypes([...WALLETS, ...await this.types(environment) ?? [], ...await this.known()]);
  }
  /** The catalog's methods the checkout may show now: the wallets and the environment's list. */
  async offered(environment) {
    return optionTypes([...WALLETS, ...await this.types(environment) ?? []]);
  }
  /** Whether a method's option may show now: the card, OTHER, a wallet, or a method of the environment's list. */
  async isOffered(environment, type) {
    return type === CARD || type === OTHER || (await this.offered(environment)).includes(type);
  }
  async fail(slot, code, status, environment) {
    const state = await this.state();
    state.errors[slot] = { code, status };
    await this.store.save(state);
    this.logger.warning("Could not read the Pay.com account's payment methods", { environment, status });
  }
  slot(environment) {
    if (!isEnvironment(environment)) {
      throw new RangeError(`Unknown environment "${String(environment)}".`);
    }
    return `${this.stack.name}_${environment}`;
  }
  async state() {
    const state = await this.store.load();
    return {
      lists: isJson(state["lists"]) ? { ...state["lists"] } : {},
      errors: isJson(state["errors"]) ? { ...state["errors"] } : {},
      known: Array.isArray(state["known"]) ? [...state["known"]] : []
    };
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
function orderMetadata(order) {
  return { order_id: order.id, ...order.key !== null && order.key !== "" && { order_key: order.key } };
}
function metadataProblem(order, metadata) {
  for (const [name, value] of Object.entries(orderMetadata(order))) {
    const sent = metadata[name];
    if (!["string", "number", "boolean"].includes(typeof sent) || String(sent) !== value) {
      return name === "order_id" ? "metadata does not name this order." : "metadata names an order of another shop.";
    }
  }
  return null;
}
function hasReference(order, reference) {
  return typeof reference === "string" && reference !== "" && (reference === order.reference || order.otherReferences.includes(reference));
}
var OrderRejected = class extends Error {
  constructor(reason) {
    super(reason);
    this.name = "OrderRejected";
  }
};

// src/core/support/money.ts
var ZERO_DECIMAL = [
  "bif",
  "clp",
  "djf",
  "gnf",
  "isk",
  "jpy",
  "kmf",
  "krw",
  "pyg",
  "rwf",
  "ugx",
  "vnd",
  "vuv",
  "xaf",
  "xof",
  "xpf"
];
var THREE_DECIMAL = ["bhd", "iqd", "jod", "kwd", "lyd", "omr", "tnd"];
var MAX_DIGITS = 15;
function exponent(currency) {
  const code = currency.toLowerCase();
  if (ZERO_DECIMAL.includes(code)) {
    return 0;
  }
  if (THREE_DECIMAL.includes(code)) {
    return 3;
  }
  return 2;
}
function toMinorUnits(decimal2, currency) {
  const value = decimal2.trim();
  const match2 = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match2) {
    throw new RangeError(`"${value}" is not a non-negative decimal amount.`);
  }
  const exp = exponent(currency);
  const whole = match2[1] ?? "";
  const fraction = match2[2] ?? "";
  const extra = fraction.slice(exp);
  if (extra !== "" && /[^0]/.test(extra)) {
    throw new RangeError(`"${value}" has more decimals than ${currency.toUpperCase()} allows (${exp}).`);
  }
  const digits = (whole + fraction.slice(0, exp).padEnd(exp, "0")).replace(/^0+/, "");
  if (digits === "") {
    return 0;
  }
  if (digits.length > MAX_DIGITS) {
    throw new RangeError(`"${value}" is too large.`);
  }
  return Number(digits);
}
function roundToMinorUnits(decimal2, currency) {
  const value = decimal2.trim();
  const match2 = /^(\d+)(?:\.(\d*))?$/.exec(value);
  if (!match2) {
    throw new RangeError(`"${value}" is not a non-negative decimal amount.`);
  }
  const exp = exponent(currency);
  const whole = match2[1] ?? "";
  const fraction = match2[2] ?? "";
  const roundUp = Number((fraction + "0").charAt(exp)) >= 5;
  const kept = whole + (exp > 0 ? "." + fraction.slice(0, exp).padEnd(exp, "0") : "");
  const minor = toMinorUnits(kept, currency);
  if (roundUp) {
    if (String(minor + 1).length > MAX_DIGITS) {
      throw new RangeError(`"${value}" is too large.`);
    }
    return minor + 1;
  }
  return minor;
}
function fromMinorUnits(minor, currency) {
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError("Minor units must be a safe integer.");
  }
  const exp = exponent(currency);
  if (exp === 0) {
    return String(minor);
  }
  const sign = minor < 0 ? "-" : "";
  const digits = String(Math.abs(minor)).padStart(exp + 1, "0");
  return `${sign}${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
}
function decimalFromUnits(units, fractionDigits) {
  if (!Number.isSafeInteger(units) || units < 0 || !Number.isInteger(fractionDigits) || fractionDigits < 0) {
    throw new RangeError("Not a non-negative amount in minor units.");
  }
  if (fractionDigits === 0) {
    return String(units);
  }
  const digits = String(units).padStart(fractionDigits + 1, "0");
  return `${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`;
}

// src/core/support/redact.ts
function redactText(text4) {
  return text4.replace(/\b(pm|tok)_[A-Za-z0-9_]+/g, "$1_\u2026").replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]").replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[ip]");
}
var SECRET_KEYS = /* @__PURE__ */ new Set([
  "secret",
  "clientsecret",
  "webhooksecret",
  "password",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "codeverifier",
  "code",
  "card",
  "cardnumber",
  "number",
  "pan",
  "cvv",
  "cvc",
  "expmonth",
  "expyear",
  "encryptedcard",
  "email",
  "ip",
  "ipaddress",
  "xforwardedfor",
  "returntoken",
  "signature",
  "paysignature"
]);
var MAX_DEPTH = 8;
function redactContext(context, depth = 0) {
  const clean2 = {};
  for (const [key, value] of Object.entries(context)) {
    const name = key.toLowerCase().replace(/[-_]/g, "");
    clean2[key] = name.endsWith("apikey") || SECRET_KEYS.has(name) ? "[redacted]" : redactValue(value, depth);
  }
  return clean2;
}
function redactValue(value, depth) {
  if (typeof value === "string") {
    return redactText(value);
  }
  if (value instanceof Error) {
    return `${value.name}: ${redactText(value.message)}`;
  }
  if (value === null || typeof value === "number" || typeof value === "boolean" || value === void 0) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return "[too deep]";
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === "object") {
    return redactContext(value, depth + 1);
  }
  return typeof value;
}
var RedactingLogger = class {
  constructor(inner) {
    this.inner = inner;
  }
  info(message2, context = {}) {
    this.inner.info(redactText(message2), redactContext(context));
  }
  warning(message2, context = {}) {
    this.inner.warning(redactText(message2), redactContext(context));
  }
  error(message2, context = {}) {
    this.inner.error(redactText(message2), redactContext(context));
  }
};

// src/core/finalizer/outcome.ts
var Outcome = {
  NO_SESSION: "no_session",
  PENDING: "pending",
  PROCESSING: "processing",
  AUTHORIZED: "authorized",
  PAID: "paid",
  FAILED: "failed",
  ALREADY_FINAL: "already_final",
  VOIDED: "voided",
  NEEDS_REVIEW: "needs_review",
  REJECTED: "rejected"
};
function result(outcome, message2, paymentId = null) {
  return { outcome, message: message2, paymentId };
}
function isSuccessful(finalized) {
  return finalized.outcome === Outcome.PAID || finalized.outcome === Outcome.PROCESSING || finalized.outcome === Outcome.AUTHORIZED || finalized.outcome === Outcome.ALREADY_FINAL;
}

// src/core/finalizer/finalizer.ts
var LOCK_WAIT_MS = 1e4;
var TAKEN = ["succeeded", "pending", "succeeded_partially"];
var DISPUTED = "The payment is disputed. Check the dispute in the Pay.com dashboard before fulfilling.";
var PARTLY_APPROVED = "Only part of the amount was approved. Check before fulfilling.";
var Finalizer = class {
  constructor(client, orders, lock, logger) {
    this.client = client;
    this.orders = orders;
    this.lock = lock;
    this.logger = logger;
  }
  /**
   * sessionId: the session a webhook is about (WebhookEvent.paymentSessionId()). When the order has
   * moved on to another one, a payment on this one is still taken for the order, or given back when
   * it has one already.
   */
  async finalize(order, trigger, sessionId = null) {
    const hasEarlierSession = Boolean(sessionId) && sessionId !== order.sessionId;
    if (!hasSession(order) && !hasCharge(order) && !this.setsUp(order) && !hasEarlierSession) {
      return result(Outcome.NO_SESSION, "The order has no Pay.com payment session.");
    }
    return this.lock.synchronized(`pay-com-finalize-${order.id}`, LOCK_WAIT_MS, async () => {
      const fresh = await this.orders.reload(order);
      if (sessionId && sessionId !== fresh.sessionId) {
        const earlier = await this.finalizeEarlierSession(fresh, sessionId, trigger);
        if (earlier !== null) {
          return earlier;
        }
      }
      if (!hasSession(fresh)) {
        return !hasCharge(fresh) && this.setsUp(fresh) ? this.finalizeSetup(fresh, trigger) : this.finalizeCharge(fresh, trigger);
      }
      if (hasCharge(fresh)) {
        const charge = await this.client.getCharge(fresh.chargeId);
        if (chargeDecides(fresh, charge)) {
          const decided = await this.decideCharge(fresh, charge);
          this.log(fresh, trigger, decided, { charge_id: fresh.chargeId });
          const again = await this.finalizeEarlierSession(await this.orders.reload(fresh), fresh.sessionId, trigger);
          const nothingNew = [Outcome.ALREADY_FINAL, Outcome.PENDING, Outcome.FAILED];
          return again !== null && !nothingNew.includes(again.outcome) ? again : decided;
        }
      }
      return this.finalizeSession(fresh, trigger);
    });
  }
  async finalizeSession(order, trigger) {
    const session = await this.knownSession(order.sessionId);
    if (session === null) {
      return result(SETTLED_STATES.includes(order.state) ? Outcome.ALREADY_FINAL : Outcome.PENDING, "Pay.com does not know the payment session.");
    }
    const decided = await this.decide(order, session);
    this.log(order, trigger, decided, { session_id: session.id, session_status: session.status });
    return decided;
  }
  /**
   * A payment on a session the order doesn't wait for: one it had before (the shopper left a payment
   * unfinished at their bank, came back and got another session), or the session of an order that a
   * server-to-server charge paid. null when nothing was paid on it, or it isn't this order's.
   * endCurrent: once this payment is the order's, end the session the order waited for.
   */
  async finalizeEarlierSession(order, sessionId, trigger, endCurrent = true) {
    const session = await this.knownSession(sessionId);
    const paymentId = session === null ? null : sessionPaymentId(session);
    if (session === null || paymentId === null) {
      return null;
    }
    const earlier = { ...order, sessionId };
    const problem = ownership(earlier, session);
    if (problem !== null) {
      this.logger.warning("Pay.com payment on another session does not belong to the order", { order_id: order.id, session_id: sessionId, payment_id: paymentId, problem });
      return null;
    }
    const decided = await this.decide(earlier, session);
    this.log(order, trigger, decided, { session_id: session.id, session_status: session.status, current_session_id: order.sessionId });
    const kept = [Outcome.PAID, Outcome.AUTHORIZED, Outcome.PROCESSING, Outcome.NEEDS_REVIEW];
    if (endCurrent && order.sessionId && order.sessionId !== sessionId && kept.includes(decided.outcome)) {
      try {
        await this.client.blockPaymentSession(order.sessionId);
      } catch (error) {
        if (!(error instanceof ApiError) && !(error instanceof TransportError)) {
          throw error;
        }
        if (error instanceof ApiError && error.isSessionAlreadyProcessed()) {
          await this.finalizeEarlierSession(await this.orders.reload(order), order.sessionId, trigger, false);
        } else {
          this.logger.warning("Pay.com session of a paid order could not be blocked", { order_id: order.id, session_id: order.sessionId });
        }
      }
    }
    return decided;
  }
  /** null for a session Pay.com doesn't know. */
  async knownSession(sessionId) {
    try {
      return await this.client.getPaymentSession(sessionId);
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 404) {
        return null;
      }
      throw error;
    }
  }
  log(order, trigger, decided, context) {
    this.logger.info("Pay.com finalize", { order_id: order.id, ...context, trigger, outcome: decided.outcome });
  }
  setsUp(order) {
    return order.setupSessionId !== null && order.setupSessionId !== "" && typeof this.orders.markSetUp === "function";
  }
  async finalizeSetup(order, trigger) {
    const session = await this.client.getSetupSession(order.setupSessionId);
    const decided = await this.decideSetup(order, session);
    this.log(order, trigger, decided, { setup_session_id: session.id, session_status: session.status });
    return decided;
  }
  async decideSetup(order, session) {
    if (order.state !== OrderState.PENDING) {
      return result(Outcome.ALREADY_FINAL, `The order is already ${order.state}.`);
    }
    let problem = null;
    if (order.amount !== 0) {
      problem = `A setup session saves a card without paying, but the order costs ${fromMinorUnits(order.amount, order.currency)} ${order.currency.toUpperCase()}.`;
    } else if (!order.customerReference || !session.customerReferenceId || order.customerReference !== session.customerReferenceId) {
      problem = "The setup session belongs to another customer.";
    }
    if (problem !== null) {
      this.logger.error("Pay.com setup session does not belong to the order", { order_id: order.id, setup_session_id: session.id, problem });
      return result(Outcome.REJECTED, problem);
    }
    if (session.status === "failed") {
      const reason = redactText(session.failureReason ?? "The card could not be saved.");
      await this.orders.markFailed(order, reason);
      return result(Outcome.FAILED, reason);
    }
    const method = setupSavedMethod(session);
    if (method === null) {
      return result(Outcome.PENDING, "The card has not been saved yet.");
    }
    if (typeof this.orders.markSetUp !== "function") {
      return result(Outcome.NO_SESSION, "The order has no Pay.com payment session.");
    }
    await this.orders.markSetUp(order, session, method);
    return result(Outcome.PAID, "The card was saved; the order has nothing to pay now.");
  }
  async finalizeCharge(order, trigger) {
    if (!hasCharge(order)) {
      return result(Outcome.NO_SESSION, "The order has no Pay.com payment session.");
    }
    const charge = await this.client.getCharge(order.chargeId);
    const decided = await this.decideCharge(order, charge);
    this.log(order, trigger, decided, { charge_id: order.chargeId, charge_status: typeof charge["status"] === "string" ? charge["status"] : "" });
    return decided;
  }
  async decideCharge(order, charge) {
    const chargeId = typeof charge["id"] === "string" ? charge["id"] : "";
    const problem = chargeOwnership(order, charge);
    if (problem !== null) {
      this.logger.error("Pay.com charge does not belong to the order", { order_id: order.id, charge_id: chargeId, problem });
      return result(Outcome.REJECTED, problem);
    }
    if (order.voidedPaymentIds.includes(chargeId)) {
      return result(Outcome.VOIDED, "This payment was already voided.", chargeId);
    }
    const status = typeof charge["status"] === "string" ? charge["status"] : "";
    if (["failed", "blocked", "requires_authentication", "requires_confirmation"].includes(status)) {
      const failure = typeof charge["failure_message"] === "string" && charge["failure_message"] !== "" ? redactText(charge["failure_message"]) : null;
      const reason = status === "requires_authentication" ? "The bank asked the customer to authenticate the payment." : failure ?? `The charge ${status === "blocked" ? "was blocked." : "failed."}`;
      if (order.state === OrderState.PENDING || awaitsFundsOf(order, chargeId)) {
        await this.orders.markFailed(order, reason);
        return result(Outcome.FAILED, reason, chargeId);
      }
      return result(
        SETTLED_STATES.includes(order.state) ? Outcome.ALREADY_FINAL : Outcome.FAILED,
        `The charge ${status}; the order is ${order.state}.`,
        chargeId
      );
    }
    if (!TAKEN.includes(status)) {
      return result(Outcome.PENDING, `Charge status is "${status}".`, chargeId);
    }
    if (closedAfterPaying(order, chargeId)) {
      return result(Outcome.ALREADY_FINAL, `The order was paid, then ${order.state}.`, chargeId);
    }
    const held = heldByAPerson(order, chargeId, chargeId);
    if (held !== null) {
      return held;
    }
    if (order.state === OrderState.PAID && order.paymentId === chargeId) {
      return this.paidAlready(order, chargeId, charge);
    }
    const settledWithOther = SETTLED_STATES.includes(order.state) && order.paymentId !== chargeId || reviewsAnother(order, [chargeId]);
    if (CLOSED_STATES.includes(order.state) || settledWithOther) {
      const late = await this.late(order, null, chargeId, settledWithOther);
      if (!("id" in late)) {
        return late;
      }
      order = late;
    }
    const amount = typeof charge["amount"] === "number" ? Math.trunc(charge["amount"]) : -1;
    const currency = typeof charge["currency"] === "string" ? charge["currency"].toLowerCase() : "";
    if (!awaitsFundsOf(order, chargeId) && (amount !== order.amount || currency !== order.currency)) {
      const reason = `Charged ${fromMinorUnits(Math.max(0, amount), currency !== "" ? currency : order.currency)} ${currency.toUpperCase()} but the order total is ${fromMinorUnits(order.amount, order.currency)} ${order.currency.toUpperCase()}. Check before fulfilling.`;
      return this.review(order, reason, chargeId);
    }
    return this.settleChargeStatus(order, null, chargeId, charge);
  }
  async decide(order, session) {
    const ownershipProblem = ownership(order, session);
    if (ownershipProblem !== null) {
      this.logger.error("Pay.com session does not belong to the order", { order_id: order.id, session_id: session.id, problem: ownershipProblem });
      return result(Outcome.REJECTED, ownershipProblem);
    }
    if (session.status === "open") {
      return order.state === OrderState.PAID || order.state === OrderState.AUTHORIZED ? result(Outcome.ALREADY_FINAL, `The order is already ${order.state}.`, order.paymentId) : result(Outcome.PENDING, "The payment has not completed yet.");
    }
    if (sessionHasFailed(session)) {
      const fundsFailed = order.state === OrderState.PROCESSING && order.paymentId !== null && order.paymentId !== "";
      if (order.state === OrderState.PENDING || fundsFailed) {
        const reason = redactText(session.failureReason ?? (sessionExpiredUnused(session) ? "The time to pay ran out." : "The payment failed."));
        await this.orders.markFailed(order, reason);
        return result(Outcome.FAILED, reason);
      }
      return result(SETTLED_STATES.includes(order.state) ? Outcome.ALREADY_FINAL : Outcome.FAILED, `The session failed; the order is ${order.state}.`);
    }
    const partly = session.status === "completed_partially";
    if (session.status !== "completed" && !partly) {
      return result(Outcome.PENDING, `Session status is "${session.status}".`);
    }
    const paymentId = sessionPaymentId(session);
    if (paymentId === null) {
      return result(Outcome.PENDING, "The session completed but has no charge or hold yet.");
    }
    if (order.voidedPaymentIds.includes(paymentId)) {
      return result(Outcome.VOIDED, "This payment was already voided.", paymentId);
    }
    if (partly && await this.client.awaitsPartialApproval(session)) {
      return result(Outcome.PENDING, "The shopper is asked whether to pay the part that was approved.", paymentId);
    }
    const sameHold = session.holdId !== null && order.paymentId === session.holdId;
    if (closedAfterPaying(order, sameHold ? session.holdId : paymentId)) {
      return result(Outcome.ALREADY_FINAL, `The order was paid, then ${order.state}.`, paymentId);
    }
    const held = heldByAPerson(order, paymentId, sameHold ? session.holdId : paymentId);
    if (held !== null) {
      return held;
    }
    const settledWithOther = SETTLED_STATES.includes(order.state) && order.paymentId !== paymentId && !sameHold || reviewsAnother(order, [session.chargeId, session.holdId]);
    if (CLOSED_STATES.includes(order.state) || settledWithOther) {
      const late = await this.late(order, session, paymentId, settledWithOther);
      if (!("id" in late)) {
        return late;
      }
      order = late;
    }
    const recorded = SETTLED_STATES.includes(order.state) && (sameHold || order.paymentId === paymentId);
    if (partly && !recorded) {
      return this.review(order, PARTLY_APPROVED, paymentId);
    }
    if (!recorded && (session.amount !== order.amount || session.currency !== order.currency)) {
      const reason = `Paid ${fromMinorUnits(session.amount, session.currency)} ${session.currency.toUpperCase()} but the order total is ${fromMinorUnits(order.amount, order.currency)} ${order.currency.toUpperCase()}. Check before fulfilling.`;
      return this.review(order, reason, paymentId);
    }
    return session.holdId !== null ? this.settleHold(order, session, session.holdId) : this.settleCharge(order, session, session.chargeId);
  }
  async settleCharge(order, session, chargeId) {
    const charge = await this.client.getCharge(chargeId);
    if (order.state === OrderState.PAID && order.paymentId === chargeId) {
      return this.paidAlready(order, chargeId, charge);
    }
    return this.settleChargeStatus(order, session, chargeId, charge);
  }
  /**
   * The amount was checked when the order was paid: a total the merchant edited since is not a
   * mismatch. A dispute opened since puts it on hold; refunds are the platform's to record.
   */
  async paidAlready(order, chargeId, charge) {
    return charge["disputed"] && order.reviewPaymentId !== chargeId ? this.review(order, DISPUTED, chargeId) : result(Outcome.ALREADY_FINAL, "The order is already paid.", chargeId);
  }
  async review(order, reason, paymentId) {
    if (order.state !== OrderState.ON_HOLD || order.reviewPaymentId !== paymentId) {
      await this.orders.markNeedsReview(order, reason, paymentId);
    }
    return result(Outcome.NEEDS_REVIEW, reason, paymentId);
  }
  async settleChargeStatus(order, session, chargeId, charge) {
    const status = typeof charge["status"] === "string" ? charge["status"] : "";
    const problem = TAKEN.includes(status) ? chargeProblem(charge) : null;
    if (problem !== null) {
      return this.review(order, problem, chargeId);
    }
    switch (status) {
      case "succeeded":
        return this.commit(order, session, chargeId, null, () => this.orders.markPaid(order, chargeId, session), result(Outcome.PAID, "Payment captured.", chargeId));
      case "pending":
        if (order.state === OrderState.PROCESSING && order.paymentId === chargeId) {
          return result(Outcome.ALREADY_FINAL, "Still waiting for the funds.", chargeId);
        }
        return this.commit(order, session, chargeId, null, () => this.orders.markProcessing(order, chargeId, session), result(Outcome.PROCESSING, "Waiting for the funds to clear.", chargeId));
      case "failed":
        if (order.state === OrderState.PENDING || awaitsFundsOf(order, chargeId)) {
          await this.orders.markFailed(order, "The charge failed.");
        }
        return result(Outcome.FAILED, "The charge failed.", chargeId);
      case "succeeded_partially":
        return this.review(order, PARTLY_APPROVED, chargeId);
      default:
        return result(Outcome.PENDING, `Charge status is "${status}".`, chargeId);
    }
  }
  async settleHold(order, session, holdId) {
    const hold = await this.client.getHold(holdId);
    const status = typeof hold["status"] === "string" ? hold["status"] : "";
    const expired = status === "expired" || Boolean(hold["canceled"]) && (status === "requires_capture" || status === "") || hold["cancellation_reason"] === "hold_on_funds_expired";
    if (expired) {
      if (order.state === OrderState.PENDING || order.state === OrderState.AUTHORIZED) {
        await this.orders.markFailed(order, "The authorization expired before it was captured.");
      }
      return result(Outcome.FAILED, "The authorization expired.", holdId);
    }
    switch (status) {
      case "requires_capture":
        if ((order.state === OrderState.AUTHORIZED || order.state === OrderState.PAID) && order.paymentId === holdId) {
          return result(Outcome.ALREADY_FINAL, `The order is already ${order.state}.`, holdId);
        }
        return this.commit(order, session, holdId, null, () => this.orders.markAuthorized(order, holdId, session), result(Outcome.AUTHORIZED, "Funds held; capture on fulfilment.", holdId));
      case "succeeded": {
        if (order.state === OrderState.PAID && order.paymentId === holdId) {
          return result(Outcome.ALREADY_FINAL, "The order is already paid.", holdId);
        }
        const captured = capturedAmount(hold);
        const wholeHold = order.state === OrderState.AUTHORIZED && order.paymentId === holdId && captured === session.amount;
        if (captured !== null && captured !== order.amount && !wholeHold) {
          const reason = `Captured ${fromMinorUnits(captured, session.currency)} ${session.currency.toUpperCase()} but the order total is ${fromMinorUnits(order.amount, order.currency)} ${order.currency.toUpperCase()}. Check before fulfilling.`;
          return this.review(order, reason, holdId);
        }
        if (chargesOf(hold).some((charge) => Boolean(charge["disputed"]))) {
          return this.review(order, DISPUTED, holdId);
        }
        return this.commit(order, session, holdId, captureChargeOf(hold, session), () => this.orders.markPaid(order, holdId, session), result(Outcome.PAID, "Hold captured.", holdId));
      }
      case "canceled":
      case "failed":
        if (order.state === OrderState.PENDING || order.state === OrderState.AUTHORIZED) {
          await this.orders.markFailed(order, `The hold was ${status}.`);
        }
        return result(Outcome.FAILED, `The hold was ${status}.`, holdId);
      default:
        return result(Outcome.PENDING, `Hold status is "${status}".`, holdId);
    }
  }
  /**
   * Settle the order with the platform. A platform that creates its order only now may refuse it
   * (OrderRejected): the money goes back, it is never kept for an order that doesn't exist.
   */
  async commit(order, session, paymentId, capturedCharge, mark, done) {
    try {
      await mark();
      return done;
    } catch (error) {
      if (!(error instanceof OrderRejected)) {
        throw error;
      }
      this.logger.warning("Pay.com payment for an order the shop refused", { order_id: order.id, payment_id: paymentId, reason: error.message });
      return this.void(order, session, paymentId, `the shop refused the order (${redactText(error.message)})`, capturedCharge);
    }
  }
  /**
   * A completed payment for an order that is closed or already paid with another payment. A
   * failed or cancelled order's own payment goes to the platform's late payment policy; anything
   * else is given back. Returns the result, or the reopened order to settle.
   */
  async late(order, session, paymentId, settledWithOther) {
    let decision = "void";
    if (!settledWithOther && typeof this.orders.latePayment === "function" && (order.state === OrderState.FAILED || order.state === OrderState.CANCELLED)) {
      decision = await this.orders.latePayment(order, paymentId);
    }
    if (decision === "reopen") {
      const reopened = await this.orders.reload(order);
      if (reopened.state === OrderState.PENDING) {
        this.logger.info("Pay.com late payment reopened the order", { order_id: order.id, payment_id: paymentId, order_state: order.state });
        return reopened;
      }
      decision = "review";
    }
    if (decision === "review") {
      const reason = `Pay.com payment ${paymentId} completed after the order was ${order.state}. Check it, then reopen the order or refund the payment.`;
      await this.orders.markNeedsReview(order, reason, paymentId);
      this.logger.warning("Pay.com late payment kept for review", { order_id: order.id, payment_id: paymentId, order_state: order.state });
      return result(Outcome.NEEDS_REVIEW, reason, paymentId);
    }
    const why = CLOSED_STATES.includes(order.state) ? `the order was already ${order.state}` : `the order was already paid with ${order.paymentId ?? "another payment method"}`;
    return this.void(order, session, paymentId, why, null);
  }
  async void(order, session, paymentId, why, capturedCharge) {
    const isHold = capturedCharge === null && session !== null && session.holdId !== null && session.chargeId === null && paymentId === session.holdId;
    let given;
    try {
      given = isHold ? await this.cancelHold(paymentId, why) : await this.refundCharge(order, capturedCharge ?? paymentId, `void-${paymentId}`, why);
    } catch (error) {
      if (error instanceof UnknownOutcomeError) {
        return this.notGivenBack(order, `Pay.com payment ${paymentId} must be given back because ${why}, but Pay.com could not confirm the refund. Check it in the Pay.com dashboard, and refund it there if needed.`, paymentId);
      }
      if (!(error instanceof ApiError) || error.isRetryable()) {
        throw error;
      }
      const refusal = redactText(error.message).replace(/\.+$/, "");
      return this.notGivenBack(order, `Pay.com payment ${paymentId} must be given back because ${why}, but Pay.com refused: ${refusal}. Refund it in the Pay.com dashboard.`, paymentId);
    }
    await this.orders.recordVoid(order, paymentId, given.note, given.how);
    this.logger.warning("Pay.com payment voided", { order_id: order.id, payment_id: paymentId, order_state: order.state });
    return result(Outcome.VOIDED, given.note, paymentId);
  }
  /** A person has to give it back. */
  async notGivenBack(order, reason, paymentId) {
    if (!reviewsAnother(order, [paymentId])) {
      return this.review(order, reason, paymentId);
    }
    await this.orders.recordVoid(order, paymentId, reason, "not_given_back");
    return result(Outcome.NEEDS_REVIEW, reason, paymentId);
  }
  async cancelHold(holdId, why) {
    await new PaymentActions(this.client).cancel(holdId, `void-${holdId}`);
    return { how: "cancelled", note: `Cancelled Pay.com hold ${holdId} because ${why}.` };
  }
  /** Throws when it can't be refunded, unless someone refunded it already. */
  async refundCharge(order, chargeId, key, why) {
    let refund;
    try {
      refund = await new PaymentActions(this.client).refund(chargeId, null, `void-${order.reference}`, key, { order_id: order.id, reason: "late_or_duplicate_payment" });
    } catch (error) {
      if (!(error instanceof ApiError) || error.isRetryable() || !(await this.client.getCharge(chargeId))["refunded"]) {
        throw error;
      }
      return { how: "refunded", note: `Pay.com charge ${chargeId} was refunded already; it had to be, because ${why}.` };
    }
    return PaymentActions.isPending(refund) ? { how: "refund_pending", note: `Refunding Pay.com charge ${chargeId} because ${why}. The refund is pending at the bank.` } : { how: "refunded", note: `Refunded Pay.com charge ${chargeId} because ${why}.` };
  }
};
function hasSession(order) {
  return order.sessionId !== null && order.sessionId !== "";
}
function hasCharge(order) {
  return order.chargeId !== null && order.chargeId !== "";
}
function chargeDecides(order, charge) {
  const chargeId = order.chargeId;
  return awaitsFundsOf(order, chargeId) || TAKEN.includes(String(charge["status"] ?? "")) && !order.voidedPaymentIds.includes(chargeId) && chargeOwnership(order, charge) === null;
}
function closedAfterPaying(order, paymentId) {
  return CLOSED_STATES.includes(order.state) && order.paymentId !== null && order.paymentId === paymentId;
}
function awaitsFundsOf(order, chargeId) {
  return order.state === OrderState.PROCESSING && order.paymentId === chargeId;
}
function heldByAPerson(order, paymentId, recordedAs) {
  const own = order.paymentId !== null && order.paymentId === recordedAs;
  if (order.state === OrderState.ON_HOLD && own) {
    return result(Outcome.ALREADY_FINAL, "The order has this payment, and is on hold.", paymentId);
  }
  const reviewed = order.reviewPaymentId !== null && [paymentId, recordedAs].includes(order.reviewPaymentId);
  if (reviewed && order.state !== OrderState.PENDING && !own) {
    return result(Outcome.NEEDS_REVIEW, "This payment waits for a decision.", paymentId);
  }
  return null;
}
function reviewsAnother(order, payments) {
  return order.state === OrderState.ON_HOLD && order.reviewPaymentId !== null && !payments.includes(order.reviewPaymentId);
}
function chargeProblem(charge) {
  if (charge["disputed"]) {
    return DISPUTED;
  }
  const refunded = typeof charge["amount_refunded"] === "number" ? charge["amount_refunded"] : 0;
  if (charge["refunded"] || refunded > 0) {
    return "The payment was refunded at Pay.com before the order was confirmed. Check before fulfilling.";
  }
  return null;
}
function chargesOf(hold) {
  return isJson(hold["charges"]) && Array.isArray(hold["charges"]["data"]) ? hold["charges"]["data"].filter(isJson) : [];
}
function capturedAmount(hold) {
  const amounts = chargesOf(hold).filter((charge) => ["succeeded", "pending"].includes(String(charge["status"] ?? "succeeded"))).map((charge) => charge["amount"]).filter((amount) => typeof amount === "number");
  return amounts.length > 0 ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
}
function captureChargeOf(hold, session) {
  const first = chargesOf(hold)[0];
  if (first && typeof first["id"] === "string") {
    return first["id"];
  }
  return session.chargeId;
}
function chargeOwnership(order, charge) {
  if (charge["id"] !== order.chargeId) {
    return "The API returned a different charge than the one on the order.";
  }
  if (!hasReference(order, charge["reference"])) {
    return "The charge reference does not match the order.";
  }
  const problem = metadataProblem(order, isJson(charge["metadata"]) ? charge["metadata"] : {});
  return problem === null ? null : `The charge ${problem}`;
}
function ownership(order, session) {
  if (session.id !== order.sessionId) {
    return "The API returned a different session than the one on the order.";
  }
  if (!hasReference(order, session.reference)) {
    return "The session reference does not match the order.";
  }
  const problem = metadataProblem(order, session.metadata);
  return problem === null ? null : `The session ${problem}`;
}

// src/core/recurring/renewal-charger.ts
var SAME_KEY_SECONDS = 82800;
var RenewalCharger = class {
  constructor(client, finalizer, orders, logger, keyScope = "") {
    this.client = client;
    this.finalizer = finalizer;
    this.orders = orders;
    this.logger = logger;
    this.keyScope = keyScope;
  }
  async charge(order, paymentMethodId, customerReferenceId, attempt, description, metadata = {}) {
    if (order.state !== OrderState.PENDING) {
      return result(Outcome.ALREADY_FINAL, `The renewal order is ${order.state}; nothing to charge.`);
    }
    if (order.chargeId) {
      return this.finalizer.finalize(order, "renewal");
    }
    if (order.reference === "" || order.amount <= 0) {
      return this.fail(order, "The renewal order has no reference or amount to charge.");
    }
    let chargeId = "";
    try {
      const charge = await this.client.createCharge(
        {
          amount: order.amount,
          currency: order.currency,
          payment_method: paymentMethodId,
          customer_reference_id: customerReferenceId,
          off_session: true,
          reference: order.reference,
          description,
          metadata: { ...metadata, ...orderMetadata(order) }
        },
        this.idempotencyKey(order, attempt)
      );
      chargeId = typeof charge["id"] === "string" ? charge["id"] : "";
    } catch (error) {
      if (error instanceof ApiError) {
        chargeId = error.chargeId() ?? "";
        if (chargeId === "") {
          if (error.isIdempotencyMismatch()) {
            return this.unconfirmed(order);
          }
          return error.isRetryable() ? this.later(order, `Pay.com answered ${error.httpStatus}.`) : this.fail(order, redactText(error.message));
        }
      } else if (error instanceof TransportError) {
        return this.later(order, error.message);
      } else {
        throw error;
      }
    }
    if (chargeId === "") {
      return this.later(order, "Pay.com did not return a charge.");
    }
    return this.decide(order, chargeId);
  }
  /**
   * An attempt whose answer never arrived, for the reconciler: asks for its charge again. Call it
   * with the same arguments the attempt had, the total included. attemptAgeSeconds: how long ago
   * the attempt was first sent.
   */
  async recover(order, paymentMethodId, customerReferenceId, attempt, description, metadata, attemptAgeSeconds) {
    if (order.state !== OrderState.PENDING || order.chargeId) {
      return this.finalizer.finalize(order, "renewal_recovery");
    }
    try {
      const charge = await this.client.getChargeByReference(order.reference);
      if (typeof charge["id"] === "string" && sentBy(charge, { ...metadata, ...orderMetadata(order) })) {
        return this.decide(order, charge["id"]);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.isRetryable()) {
          return this.later(order, `Pay.com answered ${error.httpStatus}.`);
        }
      } else if (error instanceof TransportError) {
        return this.later(order, error.message);
      } else {
        throw error;
      }
    }
    if (attemptAgeSeconds >= SAME_KEY_SECONDS) {
      return this.unconfirmed(order);
    }
    return this.charge(order, paymentMethodId, customerReferenceId, attempt, description, metadata);
  }
  /**
   * A webhook brought a charge of a renewal order (charge.*, no session of the order): when it took
   * money, record it on the order and decide. Whichever attempt it was, and also when the customer
   * opened the payment page meanwhile: a second payment is given back. Returns null when the charge
   * isn't this order's. metadata: the extra metadata this shop's renewals carry.
   */
  async adopt(order, chargeId, metadata = {}) {
    if (order.chargeId === chargeId) {
      return this.finalizer.finalize(order, "webhook");
    }
    const charge = await this.client.getCharge(chargeId);
    if (!hasReference(order, charge["reference"]) || !sentBy(charge, { ...metadata, ...orderMetadata(order) })) {
      return null;
    }
    const session = isJson(charge["payment_session"]) ? charge["payment_session"]["id"] : charge["payment_session"];
    if (typeof session === "string" && session !== "") {
      return this.finalizer.finalize(order, "webhook", session);
    }
    if (!["succeeded", "pending", "succeeded_partially"].includes(String(charge["status"] ?? ""))) {
      return result(Outcome.PENDING, "An attempt to charge the renewal was declined.", chargeId);
    }
    let taken = false;
    try {
      const decided = await this.decide(order, chargeId);
      taken = [Outcome.PAID, Outcome.PROCESSING, Outcome.ALREADY_FINAL].includes(decided.outcome);
      return decided;
    } finally {
      if (!taken && order.chargeId) {
        await this.orders.recordCharge(order, order.chargeId);
      }
    }
  }
  idempotencyKey(order, attempt) {
    return `renewal-${this.keyScope !== "" ? `${this.keyScope}-` : ""}${order.id}-${Math.max(1, attempt)}`;
  }
  async decide(order, chargeId) {
    await this.orders.recordCharge(order, chargeId);
    return this.finalizer.finalize({ ...order, chargeId }, "renewal");
  }
  /** Only a person can tell whether the customer was charged. */
  async unconfirmed(order) {
    const reason = `Pay.com never confirmed the renewal charge. Look for a payment with reference ${order.reference} in the Pay.com dashboard before charging again.`;
    await this.orders.markNeedsReview(order, reason);
    return result(Outcome.NEEDS_REVIEW, reason);
  }
  async fail(order, reason) {
    await this.orders.markFailed(order, reason);
    return result(Outcome.FAILED, reason);
  }
  later(order, why) {
    this.logger.warning("Pay.com renewal charge has no answer yet", { order_id: order.id, reason: why });
    return result(Outcome.PENDING, "The renewal charge has no answer yet; it is checked again later.");
  }
};
function sentBy(charge, expected) {
  const metadata = isJson(charge["metadata"]) ? charge["metadata"] : {};
  return Object.entries(expected).every(([key, value]) => metadata[key] !== void 0 && String(metadata[key]) === value);
}

// src/core/support/lock.ts
var LockNotAcquired = class extends Error {
  constructor(key) {
    super(`The lock "${key}" is held elsewhere.`);
    this.name = "LockNotAcquired";
  }
};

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
var FAILURE_TYPES = ["payment_session.failed", "charge.failed", "hold.failed", "hold.canceled"];
var WebhookEvent = class _WebhookEvent {
  constructor(id, type, created, data) {
    this.id = id;
    this.type = type;
    this.created = created;
    this.data = data;
  }
  /** Call only after SignatureVerifier.verify() on the same raw body. */
  static fromJson(rawBody) {
    let decoded;
    try {
      decoded = JSON.parse(rawBody);
    } catch {
      decoded = null;
    }
    if (!isJson(decoded) || decoded["id"] === void 0 || decoded["type"] === void 0) {
      throw new TypeError("Webhook body is not a Pay.com event.");
    }
    return new _WebhookEvent(
      String(decoded["id"]),
      String(decoded["type"]),
      decoded["created"] === void 0 || decoded["created"] === null ? null : String(decoded["created"]),
      isJson(decoded["data"]) ? decoded["data"] : {}
    );
  }
  /** payment_session, charge, hold, refund, … */
  resource() {
    const dot = this.type.indexOf(".");
    return dot < 0 ? this.type : this.type.slice(0, dot);
  }
  /** The merchant reference, which a session passes on to its charge or hold. */
  reference() {
    return typeof this.data["reference"] === "string" ? this.data["reference"] : null;
  }
  /** The order id the plugin put in the session's metadata, when the resource carries it. */
  orderId() {
    const metadata = this.data["metadata"];
    return isJson(metadata) && metadata["order_id"] !== void 0 && metadata["order_id"] !== null ? String(metadata["order_id"]) : null;
  }
  affectsOrderPayment() {
    return ORDER_PAYMENT_TYPES.includes(this.type);
  }
  affectsRefunds() {
    return REFUND_TYPES.includes(this.type);
  }
  /** A refund that was accepted, then failed: the customer did not get the money. */
  isRefundFailure() {
    return this.type === "refund.failed";
  }
  /** The refund (rfnd_…) a refund event is about. */
  refundId() {
    const id = this.resource() === "refund" ? this.data["id"] : null;
    return typeof id === "string" && id !== "" ? id : null;
  }
  /** The charge the event is about: the charge itself, or the one a refund or capture is of. */
  chargeId() {
    const id = this.resource() === "charge" ? this.data["id"] : this.data["charge"];
    return typeof id === "string" && id !== "" ? id : null;
  }
  isFailure() {
    return FAILURE_TYPES.includes(this.type);
  }
  /** The payment session the event is about: the session itself, or the one a charge or hold came from. */
  paymentSessionId() {
    if (this.resource() === "payment_session") {
      return typeof this.data["id"] === "string" ? this.data["id"] : null;
    }
    let session = this.data["payment_session"];
    if (isJson(session)) {
      session = session["id"];
    }
    return typeof session === "string" && session !== "" ? session : null;
  }
};

// src/core/webhook/signature.ts
import { createHmac, timingSafeEqual as timingSafeEqual2 } from "node:crypto";
var InvalidSignature = class extends Error {
  constructor(message2) {
    super(message2);
    this.name = "InvalidSignature";
  }
};
var SignatureVerifier = class {
  /** @param secrets the current secret first; during rotation, also the previous one. */
  constructor(secrets, toleranceMs = null, nowMs = () => Date.now()) {
    this.toleranceMs = toleranceMs;
    this.nowMs = nowMs;
    this.secrets = secrets.filter((secret) => secret !== "");
    if (this.secrets.length === 0) {
      throw new RangeError("At least one webhook signing secret is required.");
    }
  }
  secrets;
  verify(header, rawBody) {
    let timestamp = null;
    const signatures = [];
    for (const element of header.split(",")) {
      const at = element.indexOf("=");
      if (at < 0) {
        continue;
      }
      const name = element.slice(0, at).trim();
      const value = element.slice(at + 1).trim();
      if (name === "t") {
        timestamp = value;
      } else if (name === "v1") {
        signatures.push(value.toLowerCase());
      }
    }
    if (timestamp === null || !/^\d+$/.test(timestamp)) {
      throw new InvalidSignature("Pay-Signature has no valid timestamp.");
    }
    if (signatures.length === 0) {
      throw new InvalidSignature("Pay-Signature has no v1 signature.");
    }
    if (this.toleranceMs !== null && this.nowMs() - Number(timestamp) > this.toleranceMs) {
      throw new InvalidSignature("Pay-Signature timestamp is too old.");
    }
    for (const secret of this.secrets) {
      const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex"));
      for (const signature of signatures) {
        const given = Buffer.from(signature);
        if (given.length === expected.length && timingSafeEqual2(given, expected)) {
          return;
        }
      }
    }
    throw new InvalidSignature("Pay-Signature does not match the request body.");
  }
};

// src/connector/ct/store.ts
import { createHash as createHash2, randomUUID } from "node:crypto";

// src/connector/ct/client.ts
var CtError = class extends Error {
  constructor(status, code, message2, errors = []) {
    super(message2);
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
var TIMEOUT_MS3 = 15e3;
var CommercetoolsClient = class {
  constructor(config, fetchImpl = fetch, now = () => Date.now()) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.now = now;
  }
  token = null;
  // Carts
  getCart(id) {
    return this.api("GET", `/carts/${enc2(id)}`);
  }
  createCart(draft) {
    return this.api("POST", "/carts", draft);
  }
  updateCart(id, version, actions) {
    return this.api("POST", `/carts/${enc2(id)}`, { version, actions });
  }
  deleteCart(id, version) {
    return this.api("DELETE", `/carts/${enc2(id)}`, void 0, { version });
  }
  // Payments
  getPayment(id) {
    return this.api("GET", `/payments/${enc2(id)}`);
  }
  queryPayments(where, options = {}) {
    return this.api("GET", "/payments", void 0, { where, limit: options.limit ?? 50, sort: options.sort });
  }
  createPayment(draft) {
    return this.api("POST", "/payments", draft);
  }
  updatePayment(id, version, actions) {
    return this.api("POST", `/payments/${enc2(id)}`, { version, actions });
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
    return this.api("GET", `/orders/${enc2(id)}`);
  }
  queryOrders(where, limit = 20) {
    return this.api("GET", "/orders", void 0, { where, limit });
  }
  updateOrder(id, version, actions) {
    return this.api("POST", `/orders/${enc2(id)}`, { version, actions });
  }
  // Customers
  getCustomer(id) {
    return this.api("GET", `/customers/${enc2(id)}`);
  }
  updateCustomer(id, version, actions) {
    return this.api("POST", `/customers/${enc2(id)}`, { version, actions });
  }
  // Custom objects: the connector's own storage (cart sessions, locks, the webhook queue).
  async getCustomObject(container, key) {
    try {
      return await this.api("GET", `/custom-objects/${enc2(container)}/${enc2(key)}`);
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
    return this.api("GET", `/custom-objects/${enc2(container)}`, void 0, { where, limit: options.limit ?? 50, sort: options.sort });
  }
  async deleteCustomObject(container, key, version) {
    try {
      await this.api("DELETE", `/custom-objects/${enc2(container)}/${enc2(key)}`, void 0, { version });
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
    return this.api("GET", `/payment-methods/${enc2(id)}`);
  }
  createPaymentMethod(draft) {
    return this.api("POST", "/payment-methods", draft);
  }
  deletePaymentMethod(id, version) {
    return this.api("DELETE", `/payment-methods/${enc2(id)}`, void 0, { version });
  }
  // Types, states, subscriptions (post-deploy)
  async getByKey(endpoint, key) {
    try {
      return await this.api("GET", `/${endpoint}/key=${enc2(key)}`);
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        return null;
      }
      throw error;
    }
  }
  getById(endpoint, id) {
    return this.api("GET", `/${endpoint}/${enc2(id)}`);
  }
  create(endpoint, draft) {
    return this.api("POST", `/${endpoint}`, draft);
  }
  updateByKey(endpoint, key, version, actions) {
    return this.api("POST", `/${endpoint}/key=${enc2(key)}`, { version, actions });
  }
  updateById(endpoint, id, version, actions) {
    return this.api("POST", `/${endpoint}/${enc2(id)}`, { version, actions });
  }
  deleteByKey(endpoint, key, version) {
    return this.api("DELETE", `/${endpoint}/key=${enc2(key)}`, void 0, { version });
  }
  matchingShippingMethods(cartId) {
    return this.api("GET", "/shipping-methods/matching-cart", void 0, { cartId });
  }
  // Session API: what a storefront's x-session-id is bound to.
  async getSession(id) {
    try {
      return await this.call("GET", `${base(this.config.sessionUrl)}/${enc2(this.config.projectKey)}/sessions/${enc2(id)}`);
    } catch (error) {
      if (error instanceof CtError && (error.isNotFound() || error.status === 400)) {
        return null;
      }
      throw error;
    }
  }
  /** Checkout API: let commercetools Checkout charge a stored payment method for a recurring cart. */
  createRecurringPaymentJob(originPaymentId, paymentMethodId) {
    return this.call("POST", `${base(this.config.checkoutUrl)}/${enc2(this.config.projectKey)}/recurring-payment-jobs`, {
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
    return `${base(this.config.connectUrl)}/${enc2(this.config.projectKey)}/deployments/key=${enc2(deploymentKey)}`;
  }
  /** OAuth token introspection: is a bearer token active, and with which scopes. */
  async introspect(token2) {
    const response = await this.fetchImpl(`${base(this.config.authUrl)}/oauth/introspect`, {
      method: "POST",
      headers: { Authorization: this.basic(), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: token2 }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS3)
    });
    if (!response.ok) {
      throw new CtError(response.status, "introspection_failed", "commercetools could not check the token.");
    }
    const body = await response.json();
    return { active: body.active === true, scope: body.scope ?? "", ...body.client_id !== void 0 && { clientId: body.client_id } };
  }
  api(method, path, body, query) {
    return this.call(method, `${base(this.config.apiUrl)}/${enc2(this.config.projectKey)}${path}`, body, query);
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
        signal: AbortSignal.timeout(TIMEOUT_MS3)
      });
      if (response.status === 401 && attempt === 0) {
        this.token = null;
        continue;
      }
      const text4 = await response.text();
      const decoded = decode(text4, response.ok);
      if (!response.ok) {
        const errors = Array.isArray(decoded["errors"]) ? decoded["errors"] : [];
        const code = typeof errors[0]?.["code"] === "string" ? errors[0]["code"] : String(response.status);
        const message2 = typeof decoded["message"] === "string" ? decoded["message"] : `commercetools answered ${response.status}.`;
        throw new CtError(response.status, code, redactText(message2), errors);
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
      signal: AbortSignal.timeout(TIMEOUT_MS3)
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
function decode(text4, ok) {
  try {
    return text4 === "" ? {} : JSON.parse(text4);
  } catch (error) {
    if (ok) {
      throw error;
    }
    return {};
  }
}
function enc2(value) {
  return encodeURIComponent(value);
}
function base(url) {
  return url.replace(/\/+$/, "");
}
function lit(value) {
  return JSON.stringify(value);
}

// src/connector/ct/store.ts
var CONTAINERS = {
  carts: "pay-com-carts",
  locks: "pay-com-locks",
  webhooks: "pay-com-webhooks",
  rate: "pay-com-rate",
  connect: "pay-com-connect",
  express: "pay-com-express",
  applePay: "pay-com-apple-pay",
  settings: "pay-com-settings",
  setups: "pay-com-setups",
  methods: "pay-com-methods",
  job: "pay-com-job"
};
function objectKey(value) {
  return /^[-_~.a-zA-Z0-9]{1,200}$/.test(value) ? value : createHash2("sha256").update(value).digest("hex");
}
var LOCK_TTL_MS = 6e4;
var LOCK_POLL_MS = 150;
var CustomObjectLock = class {
  constructor(ct, now = () => Date.now(), sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
    this.ct = ct;
    this.now = now;
    this.sleep = sleep;
  }
  async synchronized(key, waitMs, fn) {
    const name = objectKey(key);
    const owner = randomUUID();
    const deadline = this.now() + waitMs;
    let held = null;
    while (held === null) {
      held = await this.tryTake(name, owner);
      if (held === null) {
        if (this.now() >= deadline) {
          throw new LockNotAcquired(key);
        }
        await this.sleep(LOCK_POLL_MS);
      }
    }
    try {
      return await fn();
    } finally {
      try {
        await this.ct.deleteCustomObject(CONTAINERS.locks, name, held);
      } catch {
      }
    }
  }
  async tryTake(name, owner) {
    const value = { owner, expiresAt: this.now() + LOCK_TTL_MS };
    try {
      return (await this.ct.putCustomObject(CONTAINERS.locks, name, value, 0)).version;
    } catch (error) {
      if (!(error instanceof CtError && error.isConcurrentModification())) {
        throw error;
      }
    }
    const current = await this.ct.getCustomObject(CONTAINERS.locks, name);
    if (current === null || current.value.expiresAt > this.now()) {
      return null;
    }
    try {
      return (await this.ct.putCustomObject(CONTAINERS.locks, name, value, current.version)).version;
    } catch (error) {
      if (error instanceof CtError && error.isConcurrentModification()) {
        return null;
      }
      throw error;
    }
  }
};
var SessionRateLimit = class {
  constructor(ct, salt, limit, windowMs, now = () => Date.now()) {
    this.ct = ct;
    this.salt = salt;
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }
  /** False when the visitor made too many sessions in this window. */
  async take(visitor) {
    if (visitor === "") {
      return true;
    }
    const window = Math.floor(this.now() / this.windowMs);
    const key = `${createHash2("sha256").update(`${this.salt}:${visitor}`).digest("hex").slice(0, 40)}-${window}`;
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.ct.getCustomObject(CONTAINERS.rate, key);
      const count = (current?.value.count ?? 0) + 1;
      if (count > this.limit) {
        return false;
      }
      try {
        await this.ct.putCustomObject(CONTAINERS.rate, key, { count, window, expiresAt: (window + 1) * this.windowMs }, current?.version ?? 0);
        return true;
      } catch (error) {
        if (!(error instanceof CtError && error.isConcurrentModification())) {
          throw error;
        }
      }
    }
    return false;
  }
};

// src/connector/http/router.ts
var HttpError = class extends Error {
  constructor(status, code, message2, extra = {}) {
    super(message2);
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.name = "HttpError";
  }
};
function json(status, body, headers = {}) {
  return { status, body, headers };
}
function redirect(location) {
  return { status: 302, headers: { Location: location, "Cache-Control": "no-store" } };
}
function bodyOf(request) {
  if (request.rawBody.trim() === "") {
    return {};
  }
  try {
    const parsed = JSON.parse(request.rawBody);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
  }
  throw new HttpError(400, "invalid_body", "The request body is not a JSON object.");
}
var Router = class {
  constructor(logger, allowedOrigins) {
    this.logger = logger;
    this.allowedOrigins = allowedOrigins;
  }
  routes = [];
  before = null;
  /** Runs before every handler (the merchant's settings, read again when they're stale). */
  beforeEach(hook) {
    this.before = hook;
    return this;
  }
  add(method, path, handler, options = {}) {
    this.routes.push({ method, parts: path.split("/").filter(Boolean), handler, cors: options.cors ?? false });
    return this;
  }
  async handle(request) {
    const segments = request.path.split("/").filter(Boolean);
    const candidates = this.routes.map((route) => ({ route, params: match(route.parts, segments) })).filter((found2) => found2.params !== null);
    if (candidates.length === 0) {
      return json(404, { error: "not_found" });
    }
    const cors = candidates.some((found2) => found2.route.cors) ? this.corsHeaders(request) : {};
    if (request.method === "OPTIONS" && Object.keys(cors).length > 0) {
      return { status: 204, headers: cors };
    }
    const found = candidates.find((candidate) => candidate.route.method === request.method);
    if (!found) {
      return json(405, { error: "method_not_allowed" }, cors);
    }
    try {
      await this.before?.();
      const response = await found.route.handler(request, found.params);
      return { ...response, headers: { "Cache-Control": "no-store", ...cors, ...response.headers } };
    } catch (error) {
      if (error instanceof HttpError) {
        return json(error.status, { error: error.code, message: error.message, ...error.extra }, cors);
      }
      this.logger.error("Pay.com connector request failed", { method: request.method, path: request.path, error: error instanceof Error ? error : String(error) });
      return json(500, { error: "internal", message: "Something went wrong. Please try again." }, cors);
    }
  }
  corsHeaders(request) {
    const origin2 = request.headers["origin"] ?? "";
    const allowed2 = this.allowedOrigins.includes("*") ? "*" : this.allowedOrigins.includes(origin2) ? origin2 : "";
    if (allowed2 === "") {
      return {};
    }
    return {
      "Access-Control-Allow-Origin": allowed2,
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Session-Id",
      "Access-Control-Max-Age": "600",
      ...allowed2 !== "*" && { Vary: "Origin" }
    };
  }
};
function match(parts, segments) {
  if (parts.length !== segments.length) {
    return null;
  }
  const params = {};
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const segment = segments[i];
    if (part.startsWith(":")) {
      params[part.slice(1)] = decodeURIComponent(segment);
    } else if (part !== segment) {
      return null;
    }
  }
  return params;
}

// src/connector/apple-pay.ts
var ASSOCIATION_PATH = "/.well-known/apple-developer-merchantid-domain-association";
var SHIPPED = "7b2276657273696f6e223a312c227073704964223a2241463934453131423138373636363742443546433639463534423643354542334341414132424542333732444646323133423644413234413742373638413230222c22637265617465644f6e223a313733363335303633313037357d";
var REFRESH_MS = 24 * 60 * 6e4;
var ApplePay = class {
  constructor(ctx, fetchImpl = fetch) {
    this.ctx = ctx;
    this.fetchImpl = fetchImpl;
  }
  /** Pay.com's file from the active environment's JS host, cached for a day, or the shipped copy. */
  async association() {
    const { ctx } = this;
    const cached = await ctx.ct.getCustomObject(CONTAINERS.applePay, "association");
    if (cached && ctx.now() - cached.value.fetchedAt < REFRESH_MS && valid(cached.value.content)) {
      return cached.value.content;
    }
    const sdk = new URL(ctx.config.sdkUrl || ctx.config.stack.sdkUrl(ctx.config.environment));
    let content = "";
    if (sdk.protocol === "https:") {
      try {
        const response = await this.fetchImpl(`https://${sdk.host}${ASSOCIATION_PATH}`, { redirect: "manual", signal: AbortSignal.timeout(3e3) });
        const body = response.status === 200 ? (await response.text()).trim() : "";
        content = valid(body) ? body : "";
      } catch {
        content = "";
      }
    }
    if (content !== "") {
      await ctx.ct.putCustomObject(CONTAINERS.applePay, "association", { content, fetchedAt: ctx.now() }, cached?.version ?? 0).catch(() => void 0);
      return content;
    }
    return cached && valid(cached.value.content) ? cached.value.content : SHIPPED;
  }
  domains() {
    return this.ctx.pay().listPaymentMethodDomains();
  }
  /** Register storefront domains with Pay.com. A failed Apple check says which domain and why. */
  async register(input) {
    const names = Array.isArray(input) ? [...new Set(input.map((name) => String(name).trim().toLowerCase()))] : [];
    if (names.length === 0 || names.some((name) => !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name))) {
      throw new HttpError(400, "invalid_domains", "List the storefront domains, like shop.example.com, without https:// or paths.");
    }
    try {
      await this.ctx.pay().registerPaymentMethodDomains(names, `apple-pay-${randomUUID2()}`);
      return { registered: names, failures: [] };
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 400) {
        return { registered: [], failures: error.details() };
      }
      throw error;
    }
  }
};
function valid(content) {
  return content.length >= 64 && content.length <= 16384 && /^[0-9a-f]+$/i.test(content);
}

// src/connector/checkout.ts
import { randomBytes as randomBytes2, randomUUID as randomUUID3 } from "node:crypto";

// src/connector/config.ts
var CONNECTOR_VERSION = "1.0.0";
var CREDENTIAL_FIELDS = {
  apiKey: "API_KEY",
  webhookSecret: "WEBHOOK_SECRET",
  previousWebhookSecret: "WEBHOOK_SECRET_PREVIOUS",
  previousWebhookSecretUntil: "WEBHOOK_SECRET_PREVIOUS_UNTIL",
  webhookEndpointId: "WEBHOOK_ENDPOINT_ID",
  keySite: "KEY_SITE",
  connection: "CONNECTION"
};
var SECURED_CREDENTIALS = ["apiKey", "webhookSecret", "previousWebhookSecret"];
function credentialName(stack, environment, field2) {
  return `${settingPrefix(stack)}${environment.toUpperCase()}_${CREDENTIAL_FIELDS[field2]}`;
}
function settingPrefix(stack) {
  return "PAY_COM_";
}
function text3(env, name, fallback = "") {
  const value = env[name];
  return value === void 0 ? fallback : value.trim();
}
function flag(env, name, fallback) {
  const value = text3(env, name).toLowerCase();
  return value === "" ? fallback : value === "true" || value === "1" || value === "yes";
}
function credentials(env, stack, environment) {
  const read2 = (field2) => text3(env, credentialName(stack, environment, field2));
  const until = Number(read2("previousWebhookSecretUntil"));
  return {
    apiKey: read2("apiKey"),
    webhookSecret: read2("webhookSecret"),
    previousWebhookSecret: read2("previousWebhookSecret"),
    previousWebhookSecretUntil: Number.isFinite(until) ? until : 0,
    webhookEndpointId: read2("webhookEndpointId"),
    keySite: read2("keySite"),
    connection: read2("connection")
  };
}
function loadConfig(env) {
  let stack = Stack.production();
  const environmentSetting2 = text3(env, `${settingPrefix(stack)}ENVIRONMENT`, "sandbox");
  if (!isEnvironment(environmentSetting2)) {
    throw new RangeError('PAY_COM_ENVIRONMENT must be "live" or "sandbox".');
  }
  const captureMode = text3(env, "PAY_COM_CAPTURE_MODE", "automatic");
  if (captureMode !== "automatic" && captureMode !== "after_order" && captureMode !== "manual") {
    throw new RangeError("PAY_COM_CAPTURE_MODE must be automatic, after_order or manual.");
  }
  const serviceUrl = text3(env, "CONNECT_SERVICE_URL", text3(env, "PAY_COM_SERVICE_URL")).replace(/\/+$/, "");
  const all = (s) => Object.fromEntries(ENVIRONMENTS.map((e) => [e, credentials(env, s, e)]));
  const mcAppEntryPoint = text3(env, "PAY_COM_MC_APP_ENTRY_POINT", "pay-com") || "pay-com";
  if (!/^[a-z0-9](?:[a-z0-9]|[-_](?=[a-z0-9])){1,63}$/.test(mcAppEntryPoint)) {
    throw new RangeError("PAY_COM_MC_APP_ENTRY_POINT must be the custom application's entryPointUriPath.");
  }
  return {
    ct: {
      projectKey: text3(env, "CTP_PROJECT_KEY"),
      clientId: text3(env, "CTP_CLIENT_ID"),
      clientSecret: text3(env, "CTP_CLIENT_SECRET"),
      authUrl: text3(env, "CTP_AUTH_URL", "https://auth.europe-west1.gcp.commercetools.com"),
      apiUrl: text3(env, "CTP_API_URL", "https://api.europe-west1.gcp.commercetools.com"),
      sessionUrl: text3(env, "CTP_SESSION_URL", "https://session.europe-west1.gcp.commercetools.com"),
      checkoutUrl: text3(env, "CTP_CHECKOUT_URL", "https://checkout.europe-west1.gcp.commercetools.com"),
      connectUrl: text3(env, "CTP_CONNECT_URL", "https://connect.europe-west1.gcp.commercetools.com")
    },
    jwksUrl: text3(env, "CTP_JWKS_URL", "https://mc-api.europe-west1.gcp.commercetools.com/.well-known/jwks.json"),
    jwtIssuer: text3(env, "CTP_JWT_ISSUER", "https://mc-api.europe-west1.gcp.commercetools.com"),
    serviceUrl,
    deploymentKey: text3(env, "PAY_COM_DEPLOYMENT_KEY"),
    stack,
    environment: environmentSetting2,
    credentials: Object.fromEntries(Stack.all().map((s) => [s.name, all(s)])),
    referencePrefix: text3(env, "PAY_COM_REFERENCE_PREFIX"),
    orderNumberPrefix: text3(env, "PAY_COM_ORDER_NUMBER_PREFIX"),
    captureMode,
    captureOn: text3(env, "PAY_COM_CAPTURE_ON", "Shipped,Delivered,Complete").split(",").map((s) => s.trim()).filter(Boolean),
    savedCards: flag(env, "PAY_COM_SAVED_CARDS", true),
    // Card fields by default, as on every platform; the drop-in where the SDK has none.
    paymentForm: text3(env, "PAY_COM_PAYMENT_FORM", "fields") === "dropin" ? "dropin" : "fields",
    expressCart: flag(env, "PAY_COM_EXPRESS_CART", true),
    expressProduct: flag(env, "PAY_COM_EXPRESS_PRODUCT", true),
    expressCheckout: flag(env, "PAY_COM_EXPRESS_CHECKOUT", true),
    expressRequiredFields: fieldList(text3(env, "PAY_COM_EXPRESS_REQUIRED_FIELDS")),
    expressFillableFields: fieldList(text3(env, "PAY_COM_EXPRESS_FILLABLE_FIELDS")),
    lockCart: flag(env, "PAY_COM_LOCK_CART", true),
    merchantReturnUrl: text3(env, "PAY_COM_MERCHANT_RETURN_URL"),
    adminReturnUrl: text3(env, "PAY_COM_ADMIN_RETURN_URL") || mcAppUrl(text3(env, "CTP_JWT_ISSUER", "https://mc-api.europe-west1.gcp.commercetools.com"), text3(env, "CTP_PROJECT_KEY"), mcAppEntryPoint),
    mcAppEntryPoint,
    allowedOrigins: text3(env, "PAY_COM_ALLOWED_ORIGINS", "*").split(",").map((s) => s.trim()).filter(Boolean),
    sessionLimit: Number(text3(env, "PAY_COM_SESSION_LIMIT", "20")) || 20,
    sessionWindowMs: 15 * 6e4,
    pendingTimeoutMs: (Number(text3(env, "PAY_COM_PENDING_TIMEOUT_MINUTES", "120")) || 120) * 6e4,
    connectIssuer: text3(env, "PAY_COM_CONNECT_ISSUER"),
    sdkUrl: text3(env, "PAY_COM_SDK_URL")
  };
}
function fieldList(value) {
  return [...new Set(value.split(",").map((name) => name.trim()).filter((name) => FIELD_NAME.test(name)))].slice(0, 30);
}
var FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
function activeCredentials(config) {
  return config.credentials[config.stack.name][config.environment];
}
function hasKey(config, environment) {
  return config.credentials[config.stack.name][environment].apiKey !== "";
}
function environmentSetting(config) {
  return `${settingPrefix(config.stack)}ENVIRONMENT`;
}
function connectIssuerOverride(config) {
  if (config.connectIssuer === "") {
    return null;
  }
  try {
    return isLocalHost(new URL(config.connectIssuer).hostname) ? config.connectIssuer : null;
  } catch {
    return null;
  }
}
function connectAvailable(config) {
  return config.stack.connectAvailable() || connectIssuerOverride(config) !== null;
}
function noKey(config) {
  const reason = noKeyReason(config.environment, { sandbox: hasKey(config, "sandbox"), live: hasKey(config, "live") });
  if (reason === null) {
    return null;
  }
  const connect = connectAvailable(config);
  const keys = Object.fromEntries(ENVIRONMENTS.map((environment) => [environment, `${credentialName(config.stack, environment, "apiKey")} in the deployment's secured configuration`]));
  const message2 = noKeyMessage(reason, { connect, environmentSetting: environmentSetting(config), keys, environment: config.environment });
  return { reason, message: connect && reason === "not_connected" ? `${message2} Or enter ${keys[config.environment]}.` : message2 };
}
function accountOf(config) {
  return `${config.stack.name}:${config.environment}`;
}
function accountCredentials(config, account) {
  const [stackName = "", environment = ""] = (account || accountOf(config)).split(":");
  const stack = Stack.all().find((known) => known.name === stackName);
  if (stack === void 0 || !isEnvironment(environment)) {
    return null;
  }
  return { stack, environment, credentials: config.credentials[stack.name][environment] };
}
function allWebhookSecrets(config, now) {
  return Object.values(config.credentials).flatMap((environments) => ENVIRONMENTS.flatMap((environment) => webhookSecrets(environments[environment], now)));
}
function webhookSecrets(credentials2, now) {
  const secrets = [credentials2.webhookSecret];
  if (credentials2.previousWebhookSecret !== "" && (credentials2.previousWebhookSecretUntil === 0 || credentials2.previousWebhookSecretUntil > now)) {
    secrets.push(credentials2.previousWebhookSecret);
  }
  return secrets.filter((secret) => secret !== "");
}
function thisSite(config) {
  return `${config.ct.projectKey} ${config.serviceUrl}`;
}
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
function mcAppPermissions(entryPoint) {
  const pascal = entryPoint.replace(/(^|-)([a-z0-9])/g, (_match, _dash, c) => c.toUpperCase()).replace(/_([a-z0-9])/g, (_match, c) => `_${c.toUpperCase()}`);
  return { view: `View${pascal}`, manage: `Manage${pascal}` };
}

// src/connector/context.ts
function notConfigured(config) {
  const missing = noKey(config);
  return new HttpError(503, "not_configured", `Pay.com is not set up for this shop yet.${missing ? ` ${missing.message}` : ""}`, missing ? { reason: missing.reason } : {});
}
var IN_PROGRESS_MESSAGE = "Your payment is still being processed. You don't need to pay again; we'll confirm your order when it clears.";
function paymentInFlight() {
  return new HttpError(409, "payment_in_flight", IN_PROGRESS_MESSAGE);
}
var OUTCOME_UNKNOWN = "Pay.com could not confirm whether this went through. Check the payment in the Pay.com dashboard before trying again.";
function isNoAnswer(error) {
  return !(error instanceof UnknownOutcomeError) && (error instanceof TransportError || error instanceof ApiError && error.isRetryable());
}
async function finalizePayment(ctx, payment, trigger, sessionId = "") {
  return ctx.finalizer(ctx.payments.account(payment)).finalize(await ctx.gateway.snapshotOf(payment), trigger, sessionId || null);
}
function lockKey(paymentId) {
  return `pay-com-finalize-${paymentId}`;
}

// src/connector/ct/custom-types.ts
var PAYMENT_INTERFACE = "pay-com";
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
async function ensureCustomerField(ct, typeId) {
  const type = await ct.getById("types", typeId);
  if (type.fieldDefinitions.some((def) => def.name === CUSTOMER_REFERENCE_FIELD)) {
    return;
  }
  try {
    await ct.updateById("types", type.id, type.version, [{ action: "addFieldDefinition", fieldDefinition: field(CUSTOMER_REFERENCE_FIELD, "Pay.com customer reference") }]);
  } catch (error) {
    if (!(error instanceof CtError && error.isConcurrentModification())) {
      throw error;
    }
  }
}

// src/connector/ct/money.ts
function payAmount(money) {
  return roundToMinorUnits(decimalFromUnits(money.centAmount, money.fractionDigits), money.currencyCode);
}
function cartTotal(cart) {
  return cart.taxedPrice?.totalGross ?? cart.totalPrice;
}
function ctMoney(minor, currency, fractionDigits) {
  const decimal2 = fromMinorUnits(minor, currency);
  return { type: "centPrecision", currencyCode: currency.toUpperCase(), fractionDigits, centAmount: unitsFromDecimal(decimal2, fractionDigits) };
}
function unitsFromDecimal(decimal2, fractionDigits) {
  const negative = decimal2.startsWith("-");
  const [whole = "0", fraction = ""] = decimal2.replace(/^-/, "").split(".");
  const roundUp = Number((fraction + "0").charAt(fractionDigits)) >= 5;
  const units = Number(whole + fraction.slice(0, fractionDigits).padEnd(fractionDigits, "0")) + (roundUp ? 1 : 0);
  return negative ? -units : units;
}
function decimal(money) {
  return decimalFromUnits(money.centAmount, money.fractionDigits);
}

// src/connector/payments.ts
import { createHash as createHash3 } from "node:crypto";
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
function hashToken(token2) {
  return createHash3("sha256").update(token2).digest("hex");
}
function cartFingerprint(cart) {
  const items = cart.lineItems.map((item) => [item.productId, item.variant?.id ?? 0, item.quantity, item.totalPrice.centAmount]).sort();
  const custom = cart.customLineItems.map((item) => [item.id, item.quantity, item.totalPrice.centAmount]).sort();
  const total = cart.taxedPrice?.totalGross ?? cart.totalPrice;
  const parts = [total.currencyCode, total.centAmount, items, custom, cart.shippingInfo?.price.centAmount ?? null, cart.shippingAddress?.country ?? null];
  return createHash3("sha256").update(JSON.stringify(parts)).digest("hex");
}
var Payments = class {
  constructor(ct, logger, now = () => Date.now()) {
    this.ct = ct;
    this.logger = logger;
    this.now = now;
  }
  get(id) {
    return this.ct.getPayment(id);
  }
  field(payment, name) {
    return payment.custom?.fields[name];
  }
  text(payment, name) {
    const value = this.field(payment, name);
    return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  }
  state(payment) {
    const value = this.text(payment, F.state);
    return value in TO_ORDER_STATE ? value : "pending";
  }
  isOurs(payment) {
    return payment.paymentMethodInfo.paymentInterface === PAYMENT_INTERFACE && payment.custom !== void 0;
  }
  /** "<stack>:<environment>" the Payment was made in: only that account's key knows its session. */
  account(payment) {
    return this.text(payment, F.account);
  }
  /** The values of a Set field. */
  list(payment, name) {
    const value = this.field(payment, name);
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  }
  /** The Finalizer's view of the Payment, before the platform checks (order cancelled, cart gone). */
  baseSnapshot(payment) {
    const charge = this.text(payment, F.chargeId);
    const setup = this.text(payment, F.setupSessionId);
    return {
      id: payment.id,
      reference: this.text(payment, F.reference),
      amount: payAmount(payment.amountPlanned),
      currency: payment.amountPlanned.currencyCode.toLowerCase(),
      state: TO_ORDER_STATE[this.state(payment)],
      sessionId: payment.interfaceId ?? null,
      paymentId: this.text(payment, F.paymentId) || null,
      voidedPaymentIds: this.list(payment, F.voided),
      chargeId: charge !== "" ? charge : null,
      setupSessionId: setup !== "" ? setup : null,
      customerReference: this.text(payment, F.customerReference) || null,
      reviewPaymentId: this.text(payment, F.reviewPaymentId) || null,
      // Every try has a Payment of its own, and its reference never changes.
      otherReferences: [],
      // metadata.order_id is this Payment's id, a UUID: no other project on the account has it.
      key: null
    };
  }
  /**
   * Update a Payment with actions built from its current version. A concurrent change (409)
   * re-reads it and builds again, so a decision is never applied to a stale Payment.
   */
  async update(payment, build2) {
    let current = payment;
    for (let attempt = 0; ; attempt++) {
      const actions = build2(current);
      if (actions.length === 0) {
        return current;
      }
      try {
        return await this.ct.updatePayment(current.id, current.version, actions);
      } catch (error) {
        if (!(error instanceof CtError && error.isConcurrentModification()) || attempt >= 2) {
          throw error;
        }
        current = await this.ct.getPayment(current.id);
      }
    }
  }
  fields(values) {
    return Object.entries(values).map(([name, value]) => value === void 0 || value === null ? { action: "setCustomField", name } : { action: "setCustomField", name, value });
  }
  note(message2, trigger = "") {
    return {
      action: "addInterfaceInteraction",
      type: { typeId: "type", key: INTERACTION_TYPE_KEY },
      fields: { message: redactText(message2).slice(0, 1e3), trigger, createdAt: new Date(this.now()).toISOString() }
    };
  }
  /** Add a transaction once per type and Pay.com id; move its state when it changes. */
  transaction(payment, type, state, interactionId, amount = payment.amountPlanned) {
    const existing = payment.transactions.find((t) => t.type === type && t.interactionId === interactionId);
    if (existing) {
      return existing.state === state ? [] : [{ action: "changeTransactionState", transactionId: existing.id, state }];
    }
    return [
      {
        action: "addTransaction",
        transaction: {
          type,
          state,
          interactionId,
          timestamp: new Date(this.now()).toISOString(),
          amount: { centAmount: amount.centAmount, currencyCode: amount.currencyCode, ...amount.fractionDigits !== void 0 && { fractionDigits: amount.fractionDigits } }
        }
      }
    ];
  }
  status(code, text4) {
    return [
      { action: "setStatusInterfaceCode", interfaceCode: code },
      { action: "setStatusInterfaceText", interfaceText: redactText(text4).slice(0, 500) }
    ];
  }
  /**
   * A payment on the session is being processed: a bank payment can take days. Noted once: from
   * then on the job watches the Payment for longer. Nothing is refused because of this note.
   */
  async markInProgress(payment) {
    return this.update(
      payment,
      (current) => this.field(current, F.inProgressSince) !== void 0 || !["pending", "failed", "cancelled"].includes(this.state(current)) ? [] : [
        ...this.fields({ [F.inProgressSince]: this.now() }),
        ...this.status("in_progress", "A payment is being processed."),
        this.note("A payment is being processed. A bank payment can take days; the order is created when it clears.")
      ]
    );
  }
  /** What the Payment shows as given back, in Pay.com minor units: refunds done, and refunds pending at the bank. */
  refunded(payment, states = ["Success", "Pending"]) {
    const voided = this.list(payment, F.voided);
    return payment.transactions.filter((t) => t.type === "Refund" && states.includes(t.state) && !voided.includes(t.interactionId ?? "")).reduce((sum, t) => sum + payAmount({ ...t.amount, fractionDigits: t.amount.fractionDigits ?? payment.amountPlanned.fractionDigits }), 0);
  }
  /** The newest of several Payments, preferring ones still tied to their cart. */
  pick(payments) {
    const ours = payments.filter((p) => this.isOurs(p));
    return ours.find((p) => this.field(p, F.released) !== true) ?? ours[0] ?? null;
  }
  async findWhere(where) {
    const found = await this.ct.queryPayments([`paymentMethodInfo(paymentInterface=${lit(PAYMENT_INTERFACE)})`, ...where], { limit: 10, sort: "createdAt desc" });
    return this.pick(found.results);
  }
  byTokenHash(hash) {
    return this.findWhere([`custom(fields(${F.returnTokenHash}=${lit(hash)})) or custom(fields(${F.browserTokenHash}=${lit(hash)}))`]);
  }
  bySessionId(sessionId) {
    return this.findWhere([`interfaceId=${lit(sessionId)}`]);
  }
  byPayComId(id) {
    return this.findWhere([`custom(fields(${F.paymentId}=${lit(id)})) or custom(fields(${F.captureChargeId}=${lit(id)})) or custom(fields(${F.chargeId}=${lit(id)}))`]);
  }
  byReference(reference) {
    return this.findWhere([`custom(fields(${F.reference}=${lit(reference)}))`]);
  }
  async byId(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return null;
    }
    try {
      const payment = await this.ct.getPayment(id);
      return this.isOurs(payment) ? payment : null;
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        return null;
      }
      throw error;
    }
  }
  /** One page of the connector's Payments, by id: an id never changes, so no page misses one or shows it twice. */
  async page(where, after, limit) {
    const found = await this.ct.queryPayments([`paymentMethodInfo(paymentInterface=${lit(PAYMENT_INTERFACE)})`, where, ...after !== "" ? [`id > ${lit(after)}`] : []], { limit, sort: "id asc" });
    return found.results;
  }
  /** Payments of a cart's Recurring Order cycle, newest first. */
  async recurringOf(cartId) {
    const found = await this.ct.queryPayments([`paymentMethodInfo(paymentInterface=${lit(PAYMENT_INTERFACE)})`, `custom(fields(${F.cartId}=${lit(cartId)} and ${F.source}=${lit("recurring")}))`], { limit: 50, sort: "createdAt desc" });
    return found.results;
  }
  /** Payments in a state, created after a time. */
  async inState(states, createdAfter, limit = 50) {
    const found = await this.ct.queryPayments(
      [
        `paymentMethodInfo(paymentInterface=${lit(PAYMENT_INTERFACE)})`,
        `custom(fields(${F.state} in (${states.map(lit).join(", ")})))`,
        `createdAt > ${lit(new Date(createdAfter).toISOString())}`
      ],
      { limit, sort: "createdAt asc" }
    );
    return found.results;
  }
  // The per-cart record.
  async cartRecord(cartId) {
    const found = await this.ct.getCustomObject(CONTAINERS.carts, cartId);
    return found ? { value: found.value, version: found.version } : null;
  }
  async saveCartRecord(cartId, value, version) {
    try {
      await this.ct.putCustomObject(CONTAINERS.carts, cartId, value, version);
    } catch (error) {
      if (error instanceof CtError && error.isConcurrentModification()) {
        this.logger.warning("Pay.com cart record changed meanwhile", { cart_id: cartId });
        return;
      }
      throw error;
    }
  }
};

// src/connector/gateway.ts
var CtOrderGateway = class {
  constructor(ct, payments, cards, config, pay, logger) {
    this.ct = ct;
    this.payments = payments;
    this.cards = cards;
    this.config = config;
    this.pay = pay;
    this.logger = logger;
  }
  /** Set by the container: captures right after the Order in after_order mode (inside the lock). */
  captureAfterOrder = null;
  async snapshotOf(payment) {
    const snapshot = this.payments.baseSnapshot(payment);
    const orderId = this.payments.text(payment, F.orderId);
    if (orderId !== "" && snapshot.state !== OrderState.CANCELLED && snapshot.state !== OrderState.FAILED) {
      const order = await this.ct.getOrder(orderId);
      if (order.orderState === "Cancelled") {
        return { ...snapshot, state: OrderState.CANCELLED };
      }
    }
    if (snapshot.state === OrderState.PENDING && this.payments.field(payment, F.released) === true) {
      return { ...snapshot, state: OrderState.CANCELLED };
    }
    if (snapshot.state === OrderState.PENDING && orderId === "" && this.payments.text(payment, F.source) !== "recurring") {
      const cart = await this.cart(payment);
      if (cart === null) {
        return { ...snapshot, state: OrderState.CANCELLED };
      }
      if (cart.cartState === "Ordered") {
        const order = await this.orderOfCart(cart.id);
        if (!order || !paysFor(order, payment.id)) {
          return { ...snapshot, state: OrderState.CANCELLED };
        }
      }
    }
    return snapshot;
  }
  async reload(order) {
    return this.snapshotOf(await this.payments.get(order.id));
  }
  async markPaid(order, paymentId, session) {
    const payment = await this.payments.get(order.id);
    const orderId = await this.ensureOrder(payment, "Paid");
    const held = paymentId.startsWith("hld_");
    const capture = held ? this.payments.text(payment, F.captureChargeId) || await this.captureChargeOf(payment, paymentId, session) : "";
    const updated = await this.payments.update(payment, (current) => [
      ...held ? this.payments.transaction(current, "Authorization", "Success", paymentId) : [],
      ...held && capture !== "" ? this.captured(current, capture) : [],
      ...!held ? this.payments.transaction(current, "Charge", "Success", paymentId) : [],
      ...this.payments.fields({
        [F.state]: "paid",
        [F.paymentId]: paymentId,
        ...capture !== "" && { [F.captureChargeId]: capture },
        ...orderId !== null && { [F.orderId]: orderId },
        [F.reviewReason]: void 0,
        [F.reviewPaymentId]: void 0,
        [F.captureDue]: void 0
      }),
      ...paidOn(current, session),
      ...methodInfo(current, session),
      ...this.payments.status("paid", "Paid with Pay.com."),
      ...this.payments.state(current) !== "paid" ? [this.payments.note(`Paid with Pay.com (${paymentId}).`)] : []
    ]);
    await this.keepCard(updated, session);
  }
  async markProcessing(order, chargeId, session) {
    const payment = await this.payments.get(order.id);
    const orderId = await this.ensureOrder(payment, "Pending");
    const updated = await this.payments.update(payment, (current) => [
      ...this.payments.transaction(current, "Charge", "Pending", chargeId),
      ...this.payments.fields({ [F.state]: "processing", [F.paymentId]: chargeId, ...orderId !== null && { [F.orderId]: orderId } }),
      ...paidOn(current, session),
      ...methodInfo(current, session),
      ...this.payments.status("processing", "Waiting for the funds to clear."),
      this.payments.note(`Pay.com charge ${chargeId} is waiting for the funds to clear.`)
    ]);
    await this.keepCard(updated, session);
  }
  async markAuthorized(order, holdId, session) {
    const payment = await this.payments.get(order.id);
    const orderId = await this.ensureOrder(payment, "Pending");
    const updated = await this.payments.update(payment, (current) => [
      ...this.payments.transaction(current, "Authorization", "Success", holdId),
      ...this.payments.fields({
        [F.state]: "authorized",
        [F.paymentId]: holdId,
        ...orderId !== null && { [F.orderId]: orderId },
        [F.reviewReason]: void 0,
        [F.reviewPaymentId]: void 0,
        // Kept until the capture is done: when Pay.com doesn't answer it, the job captures again.
        ...this.config.captureMode === "after_order" && { [F.captureDue]: true }
      }),
      ...paidOn(current, session),
      ...methodInfo(current, session),
      ...this.payments.status("authorized", "Authorized; capture on fulfilment."),
      this.payments.note(`Pay.com hold ${holdId} placed; capture it to take the payment.`)
    ]);
    await this.keepCard(updated, session);
    if (this.config.captureMode === "after_order" && this.captureAfterOrder) {
      await this.captureAfterOrder(updated);
    }
  }
  async markFailed(order, reason) {
    const payment = await this.payments.get(order.id);
    const wasAuthorized = this.payments.state(payment) === "authorized";
    const holdId = this.payments.text(payment, F.paymentId);
    await this.payments.update(payment, (current) => {
      const pendingCharge = current.transactions.find((t) => t.type === "Charge" && t.state === "Pending");
      const setup = this.payments.text(current, F.setupSessionId) !== "";
      const transaction = setup ? [] : wasAuthorized ? this.payments.transaction(current, "CancelAuthorization", "Success", holdId) : pendingCharge ? [{ action: "changeTransactionState", transactionId: pendingCharge.id, state: "Failure" }] : this.payments.transaction(current, this.config.captureMode === "automatic" ? "Charge" : "Authorization", "Failure", current.interfaceId ?? this.payments.text(current, F.chargeId));
      return [
        ...transaction,
        ...this.payments.fields({ [F.state]: "failed" }),
        ...this.payments.status("failed", reason),
        this.payments.note(`Pay.com payment failed: ${reason}`)
      ];
    });
    const orderId = this.payments.text(payment, F.orderId);
    if (orderId !== "") {
      await this.setOrderPaymentState(orderId, "Failed");
    } else {
      await this.releaseCart(payment);
    }
  }
  /**
   * A Recurring Order's free first cycle: the card is saved on the cart's setup session and
   * nothing is paid now. The card becomes the customer's stored payment method, the Order is
   * created from the locked cart, and commercetools Checkout's recurring payment job charges the
   * later cycles with it. A setup session for another cart, or an Order commercetools refuses,
   * fails the checkout instead (no money to give back).
   */
  async markSetUp(order, session, method) {
    const payment = await this.payments.get(order.id);
    const fail = async (reason) => {
      await this.payments.update(payment, () => [...this.payments.fields({ [F.state]: "failed" }), ...this.payments.status("failed", reason), this.payments.note(`Pay.com: ${reason}`)]);
      await this.releaseCart(payment);
    };
    if (String(session.metadata["cart_id"] ?? "") !== this.payments.text(payment, F.cartId)) {
      this.logger.error("Pay.com setup session is for another cart", { payment_id: payment.id, setup_session_id: session.id });
      await fail("The card was saved for another checkout.");
      return;
    }
    const customerId = payment.customer?.id;
    const stored = customerId ? (await this.cards.storeForRecurring(customerId, method, this.payments.account(payment))).id : null;
    let orderId;
    try {
      orderId = await this.ensureOrder(payment, "Paid");
    } catch (error) {
      if (!(error instanceof OrderRejected)) {
        throw error;
      }
      await fail(`The order could not be created: ${error.message}`);
      return;
    }
    const name = method.brand !== "" && /^\d{4}$/.test(method.last4) ? `${method.brand} \u2022\u2022\u2022\u2022 ${method.last4}` : "";
    const updated = await this.payments.update(payment, (current) => [
      ...this.payments.fields({ [F.state]: "paid", ...stored !== null && { [F.storedMethodId]: stored }, ...orderId !== null && { [F.orderId]: orderId } }),
      ...name !== "" && current.paymentMethodInfo.name?.["en"] !== name ? [{ action: "setMethodInfoName", name: { en: name } }] : [],
      ...this.payments.status("paid", "Card saved; nothing to pay now."),
      ...this.payments.state(current) !== "paid" ? [this.payments.note("Card saved on a Pay.com setup session; nothing was charged for this cycle.")] : []
    ]);
    const cart = await this.cart(updated);
    if (stored !== null && cart && isRecurringCart(cart)) {
      try {
        await this.ct.createRecurringPaymentJob(updated.id, stored);
      } catch (error) {
        this.logger.warning("Pay.com recurring payment job not created", { payment_id: updated.id, error: error instanceof Error ? error : String(error) });
      }
    }
  }
  async markNeedsReview(order, reason, paymentId = null) {
    const payment = await this.payments.get(order.id);
    let orderId = null;
    try {
      orderId = await this.ensureOrder(payment, "Pending");
    } catch (error) {
      if (!(error instanceof OrderRejected)) {
        throw error;
      }
      this.logger.error("Pay.com payment held for review without an order", { payment_id: payment.id, reason: error.message });
    }
    const updated = await this.payments.update(payment, () => [
      ...this.payments.fields({
        [F.state]: "review",
        [F.reviewReason]: redactText(reason).slice(0, 500),
        [F.reviewPaymentId]: paymentId ?? void 0,
        [F.captureDue]: void 0,
        ...orderId !== null && { [F.orderId]: orderId }
      }),
      ...this.payments.status("review", reason),
      this.payments.note(`Pay.com: ${reason}`)
    ]);
    await this.showReview(updated);
  }
  /** The review state on the Payment, which the Merchant Center shows and a merchant moves to accept or deny. */
  async showReview(payment) {
    try {
      await this.ct.updatePayment(payment.id, payment.version, [{ action: "transitionState", state: { typeId: "state", key: REVIEW_STATE }, force: true }]);
    } catch (error) {
      this.logger.warning("Pay.com review state not set", { payment_id: payment.id, error: error instanceof Error ? error : String(error) });
    }
  }
  async recordVoid(order, paymentId, note, how) {
    const payment = await this.payments.get(order.id);
    const before = this.payments.state(payment);
    const closes = before === "pending" || before === "failed" || before === "cancelled";
    if (how === "not_given_back") {
      await this.payments.update(payment, (current) => [
        ...this.payments.fields({
          [F.voided]: [.../* @__PURE__ */ new Set([...this.payments.list(current, F.voided), paymentId])],
          [F.reviewReason]: redactText([this.payments.text(current, F.reviewReason), note].filter(Boolean).join(" ")).slice(0, 500)
        }),
        this.payments.note(note)
      ]);
      return;
    }
    await this.payments.update(payment, (current) => [
      ...this.payments.transaction(current, how === "cancelled" ? "CancelAuthorization" : "Refund", how === "refund_pending" ? "Pending" : "Success", paymentId),
      ...this.payments.fields({ [F.voided]: [.../* @__PURE__ */ new Set([...this.payments.list(current, F.voided), paymentId])], ...closes && { [F.state]: "cancelled" } }),
      this.payments.note(note)
    ]);
    if (closes) {
      await this.releaseCart(payment);
    }
  }
  /**
   * A refund at Pay.com, on the Payment: one transaction per refund (the one that asked for it,
   * when there is one), Pending until the bank has sent the money. `charged`: what the charge took,
   * in Pay.com minor units.
   */
  async recordRefund(payment, refund, chargeId, charged, note, transactionId) {
    const refundId = String(refund["id"] ?? "");
    const state = PaymentActions.isPending(refund) ? "Pending" : "Success";
    const amount = Number(refund["amount"] ?? 0);
    const updated = await this.payments.update(payment, (current) => {
      const refunds = current.transactions.filter((t) => t.type === "Refund");
      const unconfirmed = (t) => t.state === "Pending" && t.interactionId === void 0 && payAmount({ ...current.amountPlanned, ...t.amount }) === amount;
      const existing = refunds.find((t) => t.id === transactionId || t.interactionId === refundId) ?? refunds.find(unconfirmed);
      if (existing?.state === state && existing.interactionId === refundId) {
        return [];
      }
      const others = this.payments.refunded({ ...current, transactions: current.transactions.filter((t) => t !== existing) }, ["Success"]);
      const all = state === "Success" && others + amount >= charged;
      return [
        ...existing ? [
          ...existing.state !== state ? [{ action: "changeTransactionState", transactionId: existing.id, state }] : [],
          ...existing.interactionId !== refundId ? [{ action: "changeTransactionInteractionId", transactionId: existing.id, interactionId: refundId }] : []
        ] : this.payments.transaction(current, "Refund", state, refundId, ctMoney(amount, current.amountPlanned.currencyCode, current.amountPlanned.fractionDigits)),
        ...all ? this.payments.fields({ [F.state]: "refunded", [F.paymentId]: this.payments.text(current, F.paymentId) || chargeId, [F.reviewReason]: void 0, [F.reviewPaymentId]: void 0 }) : [],
        this.payments.note(state === "Pending" ? `Refund pending at the bank (${refundId}, Pay.com charge ${chargeId}).` : note)
      ];
    });
    const orderId = this.payments.text(updated, F.orderId);
    if (state === "Success" && orderId !== "" && this.payments.list(updated, F.failedRefunds).length > 0) {
      await this.setOrderPaymentState(orderId, "Paid", "CreditOwed");
    }
  }
  /**
   * A refund the bank refused after Pay.com accepted it: the customer does not have the money.
   * Noted once per refund, and flagged for the merchant: the Order shows CreditOwed; a payment that
   * was given back without an order goes to review, where denying it refunds it again.
   */
  async recordRefundFailure(payment, refundId, chargeId) {
    if (this.payments.list(payment, F.failedRefunds).includes(refundId)) {
      return;
    }
    const reason = `Refund ${refundId} of Pay.com charge ${chargeId} failed at the bank: the customer did not get the money. Refund it again, or pay it back another way.`;
    const own = [F.paymentId, F.captureChargeId, F.chargeId].some((name) => this.payments.text(payment, name) === chargeId);
    const orderId = this.payments.text(payment, F.orderId);
    const review = !own && orderId === "";
    const updated = await this.payments.update(payment, (current) => {
      const failed = this.payments.list(current, F.failedRefunds);
      if (failed.includes(refundId)) {
        return [];
      }
      const voided = own ? [] : this.payments.list(current, F.voided);
      const transaction = current.transactions.find((t) => t.type === "Refund" && t.state !== "Failure" && (t.interactionId === refundId || voided.includes(t.interactionId ?? "")));
      return [
        ...transaction ? [{ action: "changeTransactionState", transactionId: transaction.id, state: "Failure" }] : [],
        ...this.payments.fields({
          [F.failedRefunds]: [...failed, refundId],
          ...this.payments.state(current) === "refunded" && { [F.state]: "paid" },
          ...review && { [F.state]: "review", [F.reviewReason]: reason.slice(0, 500), [F.reviewPaymentId]: chargeId }
        }),
        ...this.payments.status("refund_failed", reason),
        this.payments.note(reason)
      ];
    });
    this.logger.error("Pay.com refund failed", { payment_id: payment.id, refund_id: refundId });
    if (review) {
      await this.showReview(updated);
    } else if (orderId !== "") {
      await this.setOrderPaymentState(orderId, "CreditOwed");
    }
  }
  async addNote(order, note) {
    const payment = await this.payments.get(order.id);
    await this.payments.update(payment, () => [this.payments.note(note)]);
  }
  async recordCharge(order, chargeId) {
    const payment = await this.payments.get(order.id);
    await this.payments.update(payment, () => this.payments.fields({ [F.chargeId]: chargeId }));
  }
  /**
   * A payment that completed after this Payment was cancelled or failed: reopen it when its cart is
   * still the cart it was attached to (not ordered, the same items and total, nothing else paid),
   * locking it again; otherwise give the money back. A newer Payment nobody has paid stands down:
   * the shopper left this one unfinished at their bank or wallet, tried again, and it went through.
   */
  async latePayment(order) {
    const payment = await this.payments.get(order.id);
    const cart = await this.cart(payment);
    if (cart === null || cart.cartState === "Ordered" || cartFingerprint(cart) !== this.payments.text(payment, F.cartFingerprint)) {
      return "void";
    }
    const record = await this.payments.cartRecord(cart.id);
    const current = record?.value.currentPaymentId;
    const other = current && current !== payment.id ? await this.payments.byId(current) : null;
    if (other && !await this.standsDown(other)) {
      return "void";
    }
    const actions = [
      ...cart.cartState === "Active" ? [{ action: "freezeCart", strategy: "HardFreeze" }] : [],
      ...this.config.lockCart && !cart.lock ? [{ action: "lockCart" }] : [],
      ...!(cart.paymentInfo?.payments ?? []).some((ref) => ref.id === payment.id) ? [{ action: "addPayment", payment: { typeId: "payment", id: payment.id } }] : []
    ];
    const locked = actions.length > 0 ? await this.ct.updateCart(cart.id, cart.version, actions) : cart;
    await this.payments.update(payment, () => [
      ...this.payments.fields({ [F.state]: "pending", [F.released]: false, [F.cartVersion]: locked.version }),
      this.payments.note("A payment completed after this checkout was cancelled; its cart is unchanged, so it was reopened.")
    ]);
    if (record) {
      await this.payments.saveCartRecord(cart.id, { ...record.value, currentPaymentId: payment.id, ...other && { createdAt: 0 } }, record.version);
    }
    return "reopen";
  }
  /** Whether nothing was paid on a cart's other Payment, and nothing will be: its session is blocked first. */
  async standsDown(other) {
    if (this.payments.state(other) !== "pending") {
      return ["failed", "cancelled"].includes(this.payments.state(other));
    }
    if (other.interfaceId && await this.pay(this.payments.account(other)).releasePaymentSession(other.interfaceId) !== SessionRelease.RELEASED) {
      return false;
    }
    const updated = await this.payments.update(
      other,
      (latest) => this.payments.state(latest) === "pending" ? [...this.payments.fields({ [F.state]: "cancelled", [F.released]: true }), this.payments.note("An earlier payment for this cart went through: this one is not needed.")] : []
    );
    return this.payments.state(updated) === "cancelled";
  }
  /**
   * The Order for this Payment: created from the cart at the recorded version, or the one already
   * created. Recurring payments are ordered by commercetools Checkout (or the merchant's job).
   */
  async ensureOrder(payment, paymentState) {
    if (this.payments.text(payment, F.source) === "recurring") {
      return null;
    }
    const recorded = this.payments.text(payment, F.orderId);
    if (recorded !== "") {
      await this.setOrderPaymentState(recorded, paymentState);
      return recorded;
    }
    const cart = await this.cart(payment);
    if (cart === null) {
      throw new OrderRejected("The cart no longer exists.");
    }
    if (cart.cartState === "Ordered") {
      const order = await this.orderOfCart(cart.id);
      if (order && paysFor(order, payment.id)) {
        await this.setOrderPaymentState(order.id, paymentState);
        return order.id;
      }
      throw new OrderRejected("The cart was ordered with another payment.");
    }
    const version = Number(this.payments.field(payment, F.cartVersion));
    if (cart.version !== version) {
      throw new OrderRejected("The cart changed after the payment started.");
    }
    try {
      const created = await this.ct.createOrderFromCart({ cartId: cart.id, version, orderNumber: this.payments.text(payment, F.orderNumber), paymentState });
      this.logger.info("Pay.com created the order", { payment_id: payment.id, order_id: created.id });
      return created.id;
    } catch (error) {
      if (error instanceof CtError && error.isRefusal()) {
        throw new OrderRejected(error.isConcurrentModification() ? "The cart changed after the payment started." : `commercetools refused the order: ${error.message}`);
      }
      throw error;
    }
  }
  /** A cancelled Order keeps its state, unless money is still owed on it. `from`: only an Order in that state. */
  async setOrderPaymentState(orderId, paymentState, from) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const order = await this.ct.getOrder(orderId);
      const keeps = from !== void 0 ? order.paymentState !== from : order.orderState === "Cancelled" && paymentState !== "CreditOwed";
      if (order.paymentState === paymentState || keeps) {
        return;
      }
      try {
        await this.ct.updateOrder(order.id, order.version, [{ action: "changePaymentState", paymentState }]);
        return;
      } catch (error) {
        if (!(error instanceof CtError && error.isConcurrentModification())) {
          throw error;
        }
      }
    }
  }
  /**
   * Unlock and unfreeze the cart this Payment locked, so the shopper can change it and pay again.
   * Never a cart another Payment holds now.
   */
  async releaseCart(payment) {
    const cart = await this.cart(payment);
    if (cart === null || cart.cartState === "Ordered") {
      return;
    }
    const record = await this.payments.cartRecord(cart.id);
    if (record?.value.currentPaymentId && record.value.currentPaymentId !== payment.id) {
      return;
    }
    const actions = [...cart.lock ? [{ action: "unlockCart" }] : [], ...cart.cartState === "Frozen" ? [{ action: "unfreezeCart" }] : []];
    if (actions.length > 0) {
      await this.ct.updateCart(cart.id, cart.version, actions);
    }
    if (record?.value.currentPaymentId === payment.id) {
      const { currentPaymentId: _released, ...rest } = record.value;
      await this.payments.saveCartRecord(cart.id, { ...rest, createdAt: 0 }, record.version);
    }
  }
  async cart(payment) {
    const cartId = this.payments.text(payment, F.cartId);
    if (cartId === "") {
      return null;
    }
    try {
      return await this.ct.getCart(cartId);
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        return null;
      }
      throw error;
    }
  }
  async orderOfCart(cartId) {
    return (await this.ct.queryOrders([`cart(id=${lit(cartId)})`], 1)).results[0] ?? null;
  }
  /** The capture's Charge: a transaction the merchant added to ask for it, whose answer was lost or not clear, or a new one. */
  captured(payment, chargeId) {
    const asked = payment.transactions.find((t) => t.type === "Charge" && (t.state === "Initial" || t.state === "Pending" && t.interactionId === void 0));
    if (!asked || payment.transactions.some((t) => t.type === "Charge" && t.interactionId === chargeId) || payAmount({ ...payment.amountPlanned, ...asked.amount }) !== payAmount(payment.amountPlanned)) {
      return this.payments.transaction(payment, "Charge", "Success", chargeId);
    }
    return [{ action: "changeTransactionState", transactionId: asked.id, state: "Success" }, { action: "changeTransactionInteractionId", transactionId: asked.id, interactionId: chargeId }];
  }
  async captureChargeOf(payment, holdId, session) {
    if (session?.chargeId) {
      return session.chargeId;
    }
    const hold = await this.pay(this.payments.account(payment)).getHold(holdId);
    const charges = isJson(hold["charges"]) && Array.isArray(hold["charges"]["data"]) ? hold["charges"]["data"] : [];
    const first = charges.find(isJson);
    return first && typeof first["id"] === "string" ? first["id"] : "";
  }
  /** A card the shopper chose to save, and a recurring cart's card for commercetools Checkout. */
  async keepCard(payment, session) {
    if (session === null || sessionSavedMethod(session) === null) {
      return;
    }
    try {
      const cart = await this.cart(payment);
      const recurring = cart !== null && isRecurringCart(cart);
      const stored = await this.cards.saveFromSession(payment.customer?.id, this.payments.text(payment, F.customerReference), session, recurring, this.payments.account(payment));
      if (stored === null) {
        return;
      }
      await this.payments.update(payment, () => this.payments.fields({ [F.storedMethodId]: stored }));
      if (recurring) {
        await this.ct.createRecurringPaymentJob(payment.id, stored);
      }
    } catch (error) {
      this.logger.warning("Pay.com card not saved", { payment_id: payment.id, error: error instanceof Error ? error : String(error) });
    }
  }
};
function isRecurringCart(cart) {
  if (!cart.customerId || cart.origin === "RecurringOrder") {
    return false;
  }
  return cart.lineItems.some((item) => item.recurrenceInfo) || cart.customLineItems.some((item) => item.recurrenceInfo);
}
function paysFor(order, paymentId) {
  return (order.paymentInfo?.payments ?? []).some((ref) => ref.id === paymentId);
}
function paidOn(payment, session) {
  return session && payment.interfaceId === void 0 ? [{ action: "setInterfaceId", interfaceId: session.id }] : [];
}
function methodInfo(payment, session) {
  const details = session && isJson(session.raw["payment_method_details"]) ? session.raw["payment_method_details"] : null;
  if (!details) {
    return [];
  }
  const type = typeof details["type"] === "string" ? details["type"] : "";
  const card = isJson(details["card"]) ? details["card"] : {};
  const wallet = isJson(card["wallet"]) && typeof card["wallet"]["type"] === "string" ? card["wallet"]["type"] : "";
  const method = wallet !== "" ? wallet : type;
  const brand = typeof card["brand"] === "string" ? card["brand"] : "";
  const last4 = typeof card["last4"] === "string" ? card["last4"] : "";
  const name = brand !== "" && /^\d{4}$/.test(last4) ? `${brand} \u2022\u2022\u2022\u2022 ${last4}` : method;
  const actions = [];
  if (method !== "" && payment.paymentMethodInfo.method !== method) {
    actions.push({ action: "setMethodInfoMethod", method });
  }
  if (name !== "" && payment.paymentMethodInfo.name?.["en"] !== name) {
    actions.push({ action: "setMethodInfoName", name: { en: name } });
  }
  return actions;
}

// src/connector/checkout.ts
var Checkout = class {
  constructor(ctx) {
    this.ctx = ctx;
  }
  async session(shopper, visitor) {
    const { ctx } = this;
    const pay = ctx.pay();
    let cart = await ctx.ct.getCart(shopper.cartId);
    if (cart.cartState === "Ordered") {
      throw new HttpError(409, "cart_ordered", "This cart was already ordered.");
    }
    const attached = (await ctx.payments.cartRecord(cart.id))?.value.currentPaymentId;
    const current = attached ? await ctx.payments.byId(attached) : null;
    if (current && ctx.payments.state(current) === "pending" && await this.isBusy(current)) {
      if (await this.settleEarlier(current)) {
        throw new HttpError(409, "cart_ordered", "This cart was already ordered.");
      }
      cart = await ctx.ct.getCart(cart.id);
    }
    const total = cartTotal(cart);
    const amount = payAmount(total);
    const currency = total.currencyCode.toLowerCase();
    const record = await ctx.payments.cartRecord(cart.id);
    const customerReference = await this.customerReference(cart, record?.value);
    const saveMode = this.saveMode(cart);
    const stored = record?.value;
    if (amount === 0 && this.freeFirstCycle(cart)) {
      return this.setupSession(cart, record, customerReference, currency, visitor);
    }
    if (stored && this.reusable(stored, customerReference, saveMode, currency)) {
      try {
        const patched = stored.amount !== amount && cart.cartState === "Active";
        if (patched) {
          await pay.updatePaymentSession(stored.sessionId, { amount, currency });
        }
        const clientSecret = await pay.refreshPaymentSession(stored.sessionId);
        await ctx.payments.saveCartRecord(cart.id, { ...stored, ...patched && { amount }, createdAt: ctx.now() }, record.version);
        return this.view(stored.sessionId, clientSecret, saveMode, amount, currency, cart);
      } catch (error) {
        if (!(error instanceof ApiError) || isNoAnswer(error)) {
          throw error;
        }
      }
    }
    if (await this.retireSession(stored)) {
      throw new HttpError(409, "cart_ordered", "This cart was already ordered.");
    }
    const created = await this.createSession(cart, visitor, customerReference, saveMode, amount, currency, {});
    await ctx.payments.saveCartRecord(
      cart.id,
      {
        ...stored?.currentPaymentId !== void 0 && { currentPaymentId: stored.currentPaymentId },
        ...cart.customerId === void 0 && { guestReference: customerReference },
        sessionId: created.sessionId,
        returnTokenHash: created.tokenHash,
        customerReference,
        saveMode,
        currency,
        amount,
        account: accountOf(ctx.config),
        createdAt: ctx.now()
      },
      record?.version ?? 0
    );
    return this.view(created.sessionId, created.clientSecret, saveMode, amount, currency, cart);
  }
  async attach(shopper, body, visitor) {
    const { ctx } = this;
    const pay = ctx.pay();
    let cart = await ctx.ct.getCart(shopper.cartId);
    let record = await ctx.payments.cartRecord(cart.id);
    if (cart.cartState === "Ordered") {
      const order = await ctx.gateway.orderOfCart(cart.id);
      const paid = await this.firstOurs(order?.paymentInfo?.payments.map((ref) => ref.id) ?? []);
      if (paid) {
        return this.alreadyPaid(paid);
      }
      throw new HttpError(409, "cart_ordered", "This cart was already ordered.");
    }
    const savedCardId = typeof body.savedCardId === "string" && body.savedCardId !== "" ? body.savedCardId : null;
    const shownSession = typeof body.sessionId === "string" ? body.sessionId : "";
    const picked = isMethodType(body.method) && body.method !== OTHER ? body.method : null;
    const current = record?.value.currentPaymentId ? await ctx.payments.byId(record.value.currentPaymentId) : null;
    if (current) {
      if (this.tookPayment(current)) {
        return this.alreadyPaid(current);
      }
      if (ctx.payments.state(current) === "pending") {
        const unchanged = cart.cartState === "Frozen" && current.interfaceId === shownSession && cart.version === Number(ctx.payments.field(current, F.cartVersion)) && cartFingerprint(cart) === ctx.payments.text(current, F.cartFingerprint);
        if (unchanged) {
          await finalizePayment(ctx, current, "resubmit");
          const latest = await ctx.payments.get(current.id);
          if (this.tookPayment(latest)) {
            return this.alreadyPaid(latest);
          }
          if (ctx.payments.state(latest) === "pending" && !await this.isBusy(latest)) {
            return this.again(latest, cart, savedCardId, picked);
          }
        }
        const settled = await this.settleEarlier(await ctx.payments.get(current.id));
        if (settled) {
          return settled;
        }
        cart = await ctx.ct.getCart(cart.id);
        record = await ctx.payments.cartRecord(cart.id);
      }
    }
    validate(cart, shipsAnything(shopper));
    if (cart.cartState === "Frozen" || cart.lock) {
      await this.unlock(cart);
      cart = await ctx.ct.getCart(cart.id);
    }
    const stored = record?.value;
    const shown = shownTotal(body.total, cart);
    try {
      cart = await ctx.ct.updateCart(cart.id, cart.version, [
        { action: "recalculate", updateProductData: false },
        { action: "freezeCart", strategy: "HardFreeze" },
        ...ctx.config.lockCart ? [{ action: "lockCart" }] : []
      ]);
    } catch (error) {
      if (error instanceof CtError && error.isConcurrentModification()) {
        throw new HttpError(409, "cart_changed", "Your cart changed. Please check it and place the order again.");
      }
      if (error instanceof CtError && error.isRefusal()) {
        throw new HttpError(400, "cart_refused", error.message);
      }
      throw error;
    }
    let payment = null;
    try {
      const total = cartTotal(cart);
      const amount = payAmount(total);
      const currency = total.currencyCode.toLowerCase();
      const setup = amount === 0 && this.freeFirstCycle(cart);
      if (amount <= 0 && !setup) {
        throw new HttpError(400, "nothing_to_pay", "There is nothing to pay for this cart.");
      }
      if (total.centAmount !== shown) {
        throw new HttpError(409, "cart_changed", "The total of your cart changed. Please check it and place the order again.", { total: decimal(total) });
      }
      if (!cart.taxedPrice && cart.taxMode !== "Disabled") {
        ctx.logger.error("commercetools has no tax rate for this cart", { cart_id: cart.id, country: cart.shippingAddress?.country ?? "" });
        throw new HttpError(400, "tax_missing", "We couldn't calculate the tax for your address. Please check your address, or contact the shop.");
      }
      if (setup && savedCardId) {
        throw new HttpError(400, "card_required", "Enter the card for your subscription. Nothing is charged now.");
      }
      const source = savedCardId ? await ctx.cards.tokenFor(cart, savedCardId) : null;
      const customerReference = await this.customerReference(cart, stored);
      const saveMode = this.saveMode(cart);
      const orderNumber = await this.orderNumber(shopper);
      const reference = `${ctx.config.referencePrefix}${orderNumber}`;
      const browserToken = token();
      const reuse = stored !== void 0 && stored.sessionId === shownSession && this.reusable(stored, customerReference, saveMode, currency, setup);
      payment = await ctx.ct.createPayment({
        amountPlanned: { centAmount: total.centAmount, currencyCode: total.currencyCode, fractionDigits: total.fractionDigits },
        paymentMethodInfo: { paymentInterface: PAYMENT_INTERFACE, ...methodInfo2(source ? source.method.method ?? "card" : picked) },
        ...cart.customerId ? { customer: { typeId: "customer", id: cart.customerId } } : cart.anonymousId ? { anonymousId: cart.anonymousId } : {},
        custom: {
          type: { typeId: "type", key: PAYMENT_TYPE_KEY },
          fields: {
            [F.state]: "pending",
            [F.reference]: reference,
            [F.orderNumber]: orderNumber,
            [F.cartId]: cart.id,
            [F.cartFingerprint]: cartFingerprint(cart),
            [F.customerReference]: customerReference,
            [F.saveMode]: saveMode,
            [F.browserTokenHash]: hashToken(browserToken),
            [F.account]: accountOf(ctx.config),
            [F.source]: shopper.metadata["payComExpress"] === true ? "express" : "checkout",
            ...reuse && { [F.returnTokenHash]: stored.returnTokenHash },
            ...this.merchantReturnUrl(shopper) !== "" && { [F.merchantReturnUrl]: this.merchantReturnUrl(shopper) },
            ...source && { [F.storedMethodId]: source.method.id }
          }
        }
      });
      if (setup) {
        let setupId = reuse ? stored.sessionId : "";
        let setupTokenHash = reuse ? stored.returnTokenHash : "";
        let setupRemount;
        if (!reuse) {
          const created = await this.createSetup(cart, visitor, customerReference);
          setupId = created.sessionId;
          setupTokenHash = created.tokenHash;
          setupRemount = { sessionId: created.sessionId, clientSecret: created.clientSecret };
        }
        const attached2 = await ctx.ct.updateCart(cart.id, cart.version, [{ action: "addPayment", payment: { typeId: "payment", id: payment.id } }]);
        payment = await ctx.payments.update(payment, () => ctx.payments.fields({ [F.cartVersion]: attached2.version, [F.returnTokenHash]: setupTokenHash, [F.setupSessionId]: setupId }));
        const fresh2 = await ctx.payments.cartRecord(cart.id);
        await ctx.payments.saveCartRecord(
          cart.id,
          { ...fresh2?.value ?? {}, sessionId: setupId, returnTokenHash: setupTokenHash, customerReference, saveMode, currency, amount: 0, account: accountOf(ctx.config), createdAt: reuse ? stored.createdAt : ctx.now(), currentPaymentId: payment.id, kind: "setup" },
          fresh2?.version ?? 0
        );
        return { orderId: payment.id, returnUrl: this.returnUrl(browserToken), ...setupRemount && { remount: setupRemount } };
      }
      const fields = orderFields(ctx, cart, payment.id, reference, orderNumber, amount, currency);
      let sessionId = reuse ? stored.sessionId : "";
      let returnTokenHash = reuse ? stored.returnTokenHash : "";
      let remount;
      if (sessionId !== "") {
        try {
          await pay.updatePaymentSession(sessionId, fields);
        } catch (error) {
          if (!(error instanceof ApiError) || isNoAnswer(error)) {
            throw error;
          }
          sessionId = "";
        }
      }
      if (sessionId === "") {
        const paid = await this.retireSession(stored);
        if (paid) {
          await this.abandon(payment);
          return this.alreadyPaid(paid);
        }
        const created = await this.createSession(cart, visitor, customerReference, saveMode, amount, currency, fields);
        sessionId = created.sessionId;
        returnTokenHash = created.tokenHash;
        remount = { sessionId, clientSecret: created.clientSecret };
      }
      const attached = await ctx.ct.updateCart(cart.id, cart.version, [{ action: "addPayment", payment: { typeId: "payment", id: payment.id } }]);
      payment = await ctx.payments.update(payment, (current2) => [
        ...current2.interfaceId === void 0 ? [{ action: "setInterfaceId", interfaceId: sessionId }] : [],
        ...ctx.payments.fields({ [F.cartVersion]: attached.version, [F.returnTokenHash]: returnTokenHash })
      ]);
      const fresh = await ctx.payments.cartRecord(cart.id);
      const { kind: _setup, ...earlier } = fresh?.value ?? {};
      await ctx.payments.saveCartRecord(
        cart.id,
        {
          ...earlier,
          sessionId,
          returnTokenHash,
          customerReference,
          saveMode,
          currency,
          amount,
          account: accountOf(ctx.config),
          createdAt: remount ? ctx.now() : stored?.createdAt,
          currentPaymentId: payment.id,
          ...cart.customerId === void 0 && { guestReference: customerReference }
        },
        fresh?.version ?? 0
      );
      return {
        orderId: payment.id,
        returnUrl: this.returnUrl(browserToken),
        ...source && { source: source.token },
        ...remount && { remount }
      };
    } catch (error) {
      if (payment) {
        await this.abandon(payment).catch(() => void 0);
      } else {
        await this.unlock(cart).catch(() => void 0);
      }
      throw error;
    }
  }
  /** The shopper goes back to change the cart: block the session, cancel the Payment, unlock the cart. */
  async release(shopper) {
    const { ctx } = this;
    const record = await ctx.payments.cartRecord(shopper.cartId);
    const current = record?.value.currentPaymentId ? await ctx.payments.byId(record.value.currentPaymentId) : null;
    if (!current || ctx.payments.state(current) !== "pending") {
      const cart = await ctx.ct.getCart(shopper.cartId);
      await this.unlock(cart);
      return { released: true };
    }
    const settled = await this.settleEarlier(current);
    if (settled) {
      return { released: false, returnUrl: settled.returnUrl };
    }
    return { released: true };
  }
  /** The return URL: the server decides, then the shopper goes to the storefront with the result. */
  async returnFrom(tokenValue) {
    const { ctx } = this;
    const payment = /^[A-Za-z0-9_-]{20,100}$/.test(tokenValue) ? await ctx.payments.byTokenHash(hashToken(tokenValue)) : null;
    if (!payment) {
      return withQuery(ctx.config.merchantReturnUrl, { result: "unknown" });
    }
    const back = ctx.payments.text(payment, F.merchantReturnUrl) || ctx.config.merchantReturnUrl;
    let outcome = Outcome.PENDING;
    let inProgress = false;
    try {
      if (ctx.hasKey(ctx.payments.account(payment))) {
        const finalized = await finalizePayment(ctx, payment, "return_url");
        outcome = finalized.outcome;
        if (ctx.payments.field(payment, F.returnSeen) !== true) {
          await ctx.payments.update(await ctx.payments.get(payment.id), () => ctx.payments.fields({ [F.returnSeen]: true })).catch(() => void 0);
        }
        if (isSuccessful(finalized)) {
          outcome = "succeeded";
        }
        const latest = await ctx.payments.get(payment.id);
        if (outcome === Outcome.PENDING && ctx.payments.state(latest) === "pending" && await this.isBusy(latest)) {
          await ctx.payments.markInProgress(latest);
          inProgress = true;
        }
      }
    } catch (error) {
      ctx.logger.error("Pay.com payment could not be decided on return", { payment_id: payment.id, error: error instanceof Error ? error : String(error) });
      return withQuery(back, { paymentReference: payment.id, result: "unknown" });
    }
    const fresh = await ctx.payments.get(payment.id);
    const state = ctx.payments.state(fresh);
    const result2 = outcome === "succeeded" && state !== "failed" && state !== "cancelled" || ["paid", "processing", "authorized"].includes(state) ? "succeeded" : state === "review" ? "review" : state === "pending" ? inProgress ? "in_progress" : "open" : "failed";
    const orderNumber = ctx.payments.text(fresh, F.orderId) !== "" ? ctx.payments.text(fresh, F.orderNumber) : "";
    return withQuery(back, {
      paymentReference: fresh.id,
      result: result2,
      ...orderNumber !== "" && { orderNumber }
    });
  }
  async again(current, cart, savedCardId, picked) {
    const browserToken = token();
    const source = savedCardId ? await this.ctx.cards.tokenFor(cart, savedCardId) : null;
    const method = source ? source.method.method ?? "card" : picked;
    await this.ctx.payments.update(current, (latest) => [
      ...this.ctx.payments.fields({ [F.browserTokenHash]: hashToken(browserToken) }),
      ...method !== null && latest.paymentMethodInfo.method !== method ? [{ action: "setMethodInfoMethod", method }, { action: "setMethodInfoName", name: { en: methodName(method) } }] : []
    ]);
    return { orderId: current.id, returnUrl: this.returnUrl(browserToken), ...source && { source: source.token } };
  }
  /** Whether a Payment has the shopper's money, or a hold on it. */
  tookPayment(payment) {
    return ["paid", "processing", "authorized", "review"].includes(this.ctx.payments.state(payment));
  }
  /**
   * Whether something runs on a Payment's session: a bank payment waiting for its funds, or one the
   * shopper left unfinished. Which of them, only releasing the session tells (settleEarlier()).
   */
  async isBusy(payment) {
    const { ctx } = this;
    const account = ctx.payments.account(payment);
    if (!payment.interfaceId || !ctx.hasKey(account)) {
      return false;
    }
    const pay = ctx.pay(account);
    try {
      return await pay.isPaymentInProgress(await pay.getPaymentSession(payment.interfaceId));
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 404) {
        return false;
      }
      throw error;
    }
  }
  /**
   * An earlier pending Payment of this cart: finalize it; if it paid, that is the payment. Otherwise
   * block its session and cancel it. While a bank payment on it waits for its funds, or when Pay.com
   * doesn't answer, it stays and the shopper can't pay a second time.
   */
  async settleEarlier(current) {
    const { ctx } = this;
    const account = ctx.payments.account(current);
    if (ctx.payments.state(current) === "pending" && ctx.hasKey(account)) {
      await finalizePayment(ctx, current, "resubmit");
      let latest = await ctx.payments.get(current.id);
      if (this.tookPayment(latest)) {
        return this.alreadyPaid(latest);
      }
      if (ctx.payments.state(latest) === "pending" && latest.interfaceId) {
        const release = await ctx.pay(account).releasePaymentSession(latest.interfaceId);
        if (release === SessionRelease.COMPLETED) {
          await finalizePayment(ctx, latest, "resubmit");
          latest = await ctx.payments.get(current.id);
          if (this.tookPayment(latest)) {
            return this.alreadyPaid(latest);
          }
        }
        if (release === SessionRelease.IN_PROGRESS || release === SessionRelease.COMPLETED && ctx.payments.state(latest) === "pending") {
          await ctx.payments.markInProgress(latest);
          throw paymentInFlight();
        }
      }
    }
    await this.abandon(await ctx.payments.get(current.id));
    return null;
  }
  /**
   * The cart gets another session: nothing may be paid on the one it had. When that one took a
   * payment, returns its Payment; while a bank payment on it waits for its funds, refuses another. An
   * error is thrown, never read as "not paid".
   */
  async retireSession(stored) {
    const { ctx } = this;
    if (!stored || stored.kind === "setup" || stored.createdAt === 0 || !ctx.hasKey(stored.account)) {
      return null;
    }
    const pay = ctx.pay(stored.account);
    const release = await pay.releasePaymentSession(stored.sessionId);
    if (release === SessionRelease.IN_PROGRESS) {
      throw paymentInFlight();
    }
    if (release === SessionRelease.RELEASED) {
      return null;
    }
    const session = await pay.getPaymentSession(stored.sessionId);
    const paid = await ctx.payments.byId(String(session.metadata["order_id"] ?? ""));
    if (!paid) {
      return null;
    }
    await finalizePayment(ctx, paid, "resubmit", session.id);
    const latest = await ctx.payments.get(paid.id);
    return this.tookPayment(latest) ? latest : null;
  }
  /**
   * A cart an earlier attempt left locked, ready to change again: its Payment is settled first. The
   * way to the result, when that one paid.
   */
  async reopen(cart) {
    const { ctx } = this;
    const record = await ctx.payments.cartRecord(cart.id);
    const current = record?.value.currentPaymentId ? await ctx.payments.byId(record.value.currentPaymentId) : null;
    if (current && this.tookPayment(current)) {
      return this.alreadyPaid(current);
    }
    const settled = current && ctx.payments.state(current) === "pending" ? await this.settleEarlier(current) : null;
    if (!settled) {
      await this.unlock(cart);
    }
    return settled;
  }
  /** New sessions, per visitor and per cart: a visitor's address can be made up, the cart's session can't. */
  async limit(visitor, cart) {
    if (!await this.ctx.rateLimit.take(visitor) || !await this.ctx.rateLimit.take(`cart ${cart.id}`)) {
      throw new HttpError(429, "too_many_sessions", "Too many attempts. Please wait a few minutes and try again.");
    }
  }
  /** Cancel a Payment that won't be paid, and let go of its cart. */
  async abandon(payment) {
    const { ctx } = this;
    const updated = await ctx.payments.update(
      payment,
      (current) => ctx.payments.state(current) === "pending" ? [...ctx.payments.fields({ [F.state]: "cancelled", [F.released]: true }), ctx.payments.note("Checkout cancelled before paying.")] : []
    );
    await ctx.gateway.releaseCart(updated);
  }
  async unlock(cart) {
    if (cart.cartState === "Ordered") {
      return;
    }
    const fresh = await this.ctx.ct.getCart(cart.id);
    const actions = [...fresh.lock ? [{ action: "unlockCart" }] : [], ...fresh.cartState === "Frozen" ? [{ action: "unfreezeCart" }] : []];
    if (actions.length > 0) {
      await this.ctx.ct.updateCart(fresh.id, fresh.version, actions);
    }
  }
  async alreadyPaid(payment) {
    const browserToken = token();
    await this.ctx.payments.update(payment, () => this.ctx.payments.fields({ [F.browserTokenHash]: hashToken(browserToken) }));
    return { orderId: payment.id, returnUrl: this.returnUrl(browserToken), alreadyPaid: true };
  }
  async firstOurs(ids) {
    for (const id of ids) {
      const payment = await this.ctx.payments.byId(id);
      if (payment) {
        return payment;
      }
    }
    return null;
  }
  async createSession(cart, visitor, customerReference, saveMode, amount, currency, fields) {
    const { ctx } = this;
    await this.limit(visitor, cart);
    const returnToken = token();
    const session = await ctx.pay().createPaymentSession(
      {
        amount,
        currency,
        customer_reference_id: customerReference,
        capture: ctx.config.captureMode === "automatic",
        return_url: this.returnUrl(returnToken),
        metadata: { source: "commercetools", cart_id: cart.id, project: ctx.config.ct.projectKey, site: ctx.config.serviceUrl, plugin_version: CONNECTOR_VERSION },
        // Saves every card, whether the shopper ticks the box or not: only where the shop must have it.
        ...saveMode === "required" && { setup_future_usage: "off_session" },
        ...fields
      },
      randomUUID3()
    );
    if (!session.clientSecret) {
      throw new HttpError(502, "no_client_secret", "Pay.com did not answer as expected. Please try again.");
    }
    return { sessionId: session.id, clientSecret: session.clientSecret, tokenHash: hashToken(returnToken) };
  }
  reusable(stored, customerReference, saveMode, currency, setup = false) {
    return SessionLifetime.isFresh(stored.createdAt, this.ctx.now()) && stored.account === accountOf(this.ctx.config) && stored.customerReference === customerReference && stored.saveMode === saveMode && stored.currency === currency && stored.kind === "setup" === setup;
  }
  /** A Recurring Order whose first cycle costs nothing: its card is saved on a setup session instead, saved cards on or off. */
  freeFirstCycle(cart) {
    return isRecurringCart(cart);
  }
  /** The cart's setup session: new each time the form mounts, for the customer's own reference. */
  async setupSession(cart, record, customerReference, currency, visitor) {
    const { ctx } = this;
    const created = await this.createSetup(cart, visitor, customerReference);
    await ctx.payments.saveCartRecord(
      cart.id,
      {
        ...record?.value.currentPaymentId !== void 0 && { currentPaymentId: record.value.currentPaymentId },
        sessionId: created.sessionId,
        returnTokenHash: created.tokenHash,
        customerReference,
        saveMode: "required",
        currency,
        amount: 0,
        account: accountOf(ctx.config),
        createdAt: ctx.now(),
        kind: "setup"
      },
      record?.version ?? 0
    );
    return { ...this.view(created.sessionId, created.clientSecret, "required", 0, currency, cart), setup: true };
  }
  async createSetup(cart, visitor, customerReference) {
    const { ctx } = this;
    await this.limit(visitor, cart);
    const returnToken = token();
    const session = await ctx.pay().createSetupSession(
      {
        customer_reference_id: customerReference,
        setup_future_usage: "off_session",
        return_url: this.returnUrl(returnToken),
        metadata: { source: "commercetools", purpose: "recurring_order", cart_id: cart.id, project: ctx.config.ct.projectKey, site: ctx.config.serviceUrl, plugin_version: CONNECTOR_VERSION }
      },
      randomUUID3()
    );
    if (!session.clientSecret) {
      throw new HttpError(502, "no_client_secret", "Pay.com did not answer as expected. Please try again.");
    }
    return { sessionId: session.id, clientSecret: session.clientSecret, tokenHash: hashToken(returnToken) };
  }
  async customerReference(cart, record) {
    if (cart.customerId) {
      return this.ctx.cards.customerReference(cart.customerId);
    }
    return record?.guestReference ?? `ct-guest-${randomUUID3()}`;
  }
  /**
   * "optional" lets the drop-in ask. A recurring cart's card is saved for its later cycles even
   * with saved cards off, as WooCommerce saves a subscription's (SessionService::save_mode()).
   */
  saveMode(cart) {
    if (!cart.customerId) {
      return "off";
    }
    if (isRecurringCart(cart)) {
      return "required";
    }
    if (!this.ctx.config.savedCards) {
      return "off";
    }
    return this.ctx.config.paymentForm === "fields" ? "off" : "optional";
  }
  /** The number the shop reserved for this cart, unless an Order has it: commercetools would refuse the second one after the charge. */
  async orderNumber(shopper) {
    const future = shopper.metadata["futureOrderNumber"];
    if (typeof future === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(future) && (await this.ctx.ct.queryOrders([`orderNumber=${lit(future)}`], 1)).results.length === 0) {
      return future;
    }
    return `${this.ctx.config.orderNumberPrefix}${this.ctx.now().toString(36).toUpperCase()}${randomBytes2(3).toString("hex").toUpperCase()}`;
  }
  merchantReturnUrl(shopper) {
    const url = shopper.metadata["merchantReturnUrl"];
    return typeof url === "string" && safeUrl(url) ? url : "";
  }
  returnUrl(returnToken) {
    return `${this.ctx.config.serviceUrl}/payments/return?t=${returnToken}`;
  }
  view(sessionId, clientSecret, saveCard, amount, currency, cart) {
    const { config } = this.ctx;
    return {
      sessionId,
      clientSecret,
      saveCard,
      sdkUrl: config.sdkUrl || config.stack.sdkUrl(config.environment),
      environment: config.environment,
      paymentForm: config.paymentForm,
      amount,
      currency,
      total: decimal(cartTotal(cart)),
      savedCards: config.savedCards && cart.customerId !== void 0
    };
  }
};
function methodInfo2(method) {
  return method ? { method, name: { en: methodName(method) } } : {};
}
function shipsAnything(shopper) {
  return shopper.metadata["nothingToShip"] !== true;
}
function shownTotal(shown, cart) {
  const total = cartTotal(cart);
  return typeof shown === "string" && /^\d{1,12}(\.\d{1,4})?$/.test(shown) ? unitsFromDecimal(shown, total.fractionDigits) : total.centAmount;
}
function validate(cart, ships) {
  if (cart.lineItems.length + cart.customLineItems.length === 0) {
    throw new HttpError(400, "cart_empty", "Your cart is empty.");
  }
  if (!cart.customerEmail) {
    throw new HttpError(400, "email_required", "Please enter your email address.");
  }
  if (!cart.billingAddress?.country) {
    throw new HttpError(400, "billing_address_required", "Please enter your billing address.");
  }
  if (!cart.shippingAddress?.country && cart.shippingMode !== "Multiple") {
    throw new HttpError(400, "shipping_address_required", ships ? "Please enter your shipping address." : "Please enter your address.");
  }
  if (ships && !cart.shippingInfo && cart.shippingMode !== "Multiple") {
    throw new HttpError(400, "shipping_method_required", "Please choose a shipping method.");
  }
}
function orderFields(ctx, cart, paymentId, reference, orderNumber, amount, currency) {
  const billing = cart.billingAddress;
  const shipping = cart.shippingAddress;
  return {
    amount,
    currency,
    reference,
    description: `Order ${orderNumber}`,
    metadata: {
      order_id: paymentId,
      cart_id: cart.id,
      order_number: orderNumber,
      project: ctx.config.ct.projectKey,
      source: "commercetools",
      site: ctx.config.serviceUrl,
      plugin_version: CONNECTOR_VERSION
    },
    ...billing && {
      billing_details: compact({ name: fullName(billing), email: cart.customerEmail ?? billing.email, phone: billing.phone ?? billing.mobile, address: address(billing) })
    },
    ...shipping && { shipping: compact({ name: fullName(shipping), phone: shipping.phone ?? shipping.mobile, address: address(shipping) }) }
  };
}
function fullName(address2) {
  return [address2.firstName, address2.lastName].filter(Boolean).join(" ");
}
function address(value) {
  return compact({
    line1: [value.streetName, value.streetNumber].filter(Boolean).join(" "),
    line2: value.additionalStreetInfo,
    city: value.city,
    state: value.state ?? value.region,
    country: value.country,
    postal_code: value.postalCode
  });
}
function compact(values) {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== void 0 && v !== "" && !(typeof v === "object" && v !== null && Object.keys(v).length === 0)));
}
function token() {
  return randomBytes2(30).toString("base64url");
}
function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}
function withQuery(url, params) {
  if (!safeUrl(url)) {
    return `/?${new URLSearchParams(params).toString()}`;
  }
  const target = new URL(url);
  for (const [name, value] of Object.entries(params)) {
    target.searchParams.set(name, value);
  }
  return target.toString();
}

// src/connector/connect-flow.ts
import { createHash as createHash4 } from "node:crypto";
var KEYED_APPLICATIONS = ["service", "event", "job"];
var BUSY = ["Queued", "Deploying", "Undeploying"];
var DeploymentSecretStore = class {
  constructor(ct, config, env) {
    this.ct = ct;
    this.config = config;
    this.env = env;
  }
  async ready() {
    if (this.config.deploymentKey === "") {
      throw new HttpError(409, "deployment_unknown", "Set PAY_COM_DEPLOYMENT_KEY so Connect can store the keys, or enter them in the deployment.");
    }
    const { status } = await this.ct.getDeployment(this.config.deploymentKey);
    if (status !== void 0 && BUSY.includes(status)) {
      throw new HttpError(409, "deployment_busy", "The connector is being redeployed. Try again in a few minutes.");
    }
  }
  async save(stack, changes) {
    await this.ready();
    const values = Object.fromEntries(
      Object.entries(this.env).filter((entry) => /^(PAY_COM_|CTP_)/.test(entry[0]) && typeof entry[1] === "string" && entry[1] !== "")
    );
    for (const environment of ENVIRONMENTS) {
      for (const [field2, value] of Object.entries(changes[environment] ?? {})) {
        values[credentialName(stack, environment, field2)] = value;
      }
    }
    const secured = /* @__PURE__ */ new Set(["CTP_CLIENT_SECRET", ...Stack.all().flatMap((s) => ENVIRONMENTS.flatMap((e) => SECURED_CREDENTIALS.map((f) => credentialName(s, e, f))))]);
    const pairs = (keep) => Object.entries(values).filter(([key]) => keep(key)).map(([key, value]) => ({ key, value }));
    await this.ct.redeploy(
      this.config.deploymentKey,
      KEYED_APPLICATIONS.map((applicationName) => ({
        applicationName,
        standardConfiguration: pairs((key) => !secured.has(key)),
        securedConfiguration: pairs((key) => secured.has(key))
      }))
    );
  }
};
var PENDING_MS = 15 * 6e4;
var REPLACED_SECRET_KEPT_MS = 24 * 60 * 6e4;
var ConnectFlow = class {
  constructor(ctx, store, umTransport, payTransport, methods) {
    this.ctx = ctx;
    this.store = store;
    this.umTransport = umTransport;
    this.payTransport = payTransport;
    this.methods = methods;
  }
  async start(userId, requested) {
    const { ctx } = this;
    const environments = (Array.isArray(requested) && requested.length > 0 ? requested : ENVIRONMENTS).filter(isEnvironment);
    if (environments.length === 0) {
      throw new HttpError(400, "invalid_environments", "Connect live, sandbox or both.");
    }
    if (!this.available()) {
      const keys = ENVIRONMENTS.map((environment) => credentialName(ctx.config.stack, environment, "apiKey")).join(" and ");
      throw new HttpError(409, "connect_unavailable", `Connecting is not available yet: enter ${keys} in the deployment's secured configuration.`);
    }
    if (!this.secureService()) {
      throw new HttpError(409, "https_required", "The service must run on https to connect.");
    }
    await this.store.ready?.();
    const started = await this.client().start({
      platform: "commercetools",
      siteUrl: `${ctx.config.serviceUrl}/`,
      redirectUri: `${ctx.config.serviceUrl}/connect/return`,
      environments,
      pluginVersion: CONNECTOR_VERSION
    });
    const stored = { pending: started.pending, userId, stack: ctx.config.stack.name, expiresAt: ctx.now() + PENDING_MS };
    await ctx.ct.putCustomObject(CONTAINERS.connect, stateKey(started.pending.state), stored, 0);
    return { authorizeUrl: started.authorizeUrl };
  }
  /** The browser comes back from Pay.com. Returns where to send it. */
  async complete(query) {
    const { ctx } = this;
    const back = (result2) => withQuery(ctx.config.adminReturnUrl, { pay_com_connect: result2 });
    const state = query.get("state") ?? "";
    if (state === "") {
      return back("expired");
    }
    const stored = await ctx.ct.getCustomObject(CONTAINERS.connect, stateKey(state));
    if (!stored) {
      return back("expired");
    }
    try {
      await ctx.ct.deleteCustomObject(CONTAINERS.connect, stored.key, stored.version);
    } catch (error) {
      if (error instanceof CtError && error.isConcurrentModification()) {
        return back("expired");
      }
      throw error;
    }
    if (stored.value.expiresAt < ctx.now() || stored.value.stack !== ctx.config.stack.name) {
      return back("expired");
    }
    try {
      const connections = await this.client().complete(stored.value.pending, Object.fromEntries(query.entries()));
      if (!await this.install(connections)) {
        return back("not_stored");
      }
      ctx.logger.info("Pay.com connected", { environments: Object.keys(connections).join(","), by: stored.value.userId });
      return back("connected");
    } catch (error) {
      if (error instanceof ConnectError) {
        ctx.logger.warning("Pay.com connect failed", { reason: error.reason });
        return back(error.reason);
      }
      throw error;
    }
  }
  async disconnect(requested, by = "api") {
    const environment = isEnvironment(requested) ? requested : null;
    if (!environment) {
      throw new HttpError(400, "invalid_environment", "Disconnect live or sandbox.");
    }
    const current = { ...this.ctx.config.credentials[this.ctx.config.stack.name][environment] };
    await this.store.save(this.ctx.config.stack, { [environment]: { apiKey: "", webhookSecret: "", webhookEndpointId: "", keySite: "", connection: "" } });
    await this.retire(environment, current);
    await this.methods.forget(environment).catch((error) => this.ctx.logger.warning("Could not forget the Pay.com account's payment methods", { environment, error: error instanceof Error ? error : String(error) }));
    this.ctx.logger.info("Pay.com disconnected", { environment, by });
    return { disconnected: environment };
  }
  status() {
    const { config } = this.ctx;
    const missing = noKey(config);
    return {
      stack: config.stack.name,
      environment: config.environment,
      connectAvailable: this.available(),
      // The active environment has no key: which one, and the ways out.
      noKey: missing?.message ?? null,
      noKeyReason: missing?.reason ?? null,
      keyNames: Object.fromEntries(ENVIRONMENTS.map((environment) => [environment, credentialName(config.stack, environment, "apiKey")])),
      environments: Object.fromEntries(
        ENVIRONMENTS.map((environment) => {
          const c = config.credentials[config.stack.name][environment];
          let connection = {};
          try {
            connection = c.connection !== "" ? JSON.parse(c.connection) : {};
          } catch {
            connection = {};
          }
          const merchant = typeof connection.merchantName === "string" ? connection.merchantName : "";
          const merchantId = typeof connection.merchantId === "string" ? connection.merchantId : "";
          return [
            environment,
            {
              connected: c.apiKey !== "",
              keyHint: c.apiKey !== "" ? `\u2026${c.apiKey.slice(-4)}` : "",
              merchant,
              merchantId,
              webhook: c.webhookSecret !== "",
              // A key connected from another deployment (a copy) is only forgotten here, never revoked.
              connectedHere: c.keySite === "" || c.keySite === thisSite(config),
              // Entered by hand in the deployment rather than through Connect.
              manual: c.apiKey !== "" && c.keySite === ""
            }
          ];
        })
      )
    };
  }
  /**
   * The new keys, each with a webhook endpoint of its own, stored together; the replaced ones are
   * retired only after that. False when they couldn't be stored: then the new ones are given up, and
   * the deployment goes on with what it has.
   */
  async install(connections) {
    const { ctx } = this;
    const stack = ctx.config.stack;
    const site = thisSite(ctx.config);
    const added = [];
    try {
      for (const environment of ENVIRONMENTS) {
        const connection = connections[environment];
        if (!connection) {
          continue;
        }
        const key = connection.apiKey;
        const current = { ...ctx.config.credentials[stack.name][environment] };
        const client = new PayComClient(this.payTransport, key, stack.apiBaseUrl(environment), `pay-com-commercetools/${CONNECTOR_VERSION}`);
        const changes = {
          apiKey: key,
          keySite: site,
          connection: JSON.stringify({ id: connection.id, merchantId: connection.merchantId, merchantName: connection.merchantName, environment })
        };
        added.push({ environment, current, changes, client });
        const endpoint = await client.createWebhookEndpoint(
          `${ctx.config.serviceUrl}/webhooks/pay-com`,
          [...ORDER_PAYMENT_TYPES, ...REFUND_TYPES],
          `commercetools \xB7 ${ctx.config.ct.projectKey}`,
          `webhook-${connection.id}`
        );
        changes.webhookSecret = endpoint.secret;
        changes.webhookEndpointId = endpoint.id;
        if (current.webhookSecret !== "" && current.webhookSecret !== endpoint.secret) {
          changes.previousWebhookSecret = current.webhookSecret;
          changes.previousWebhookSecretUntil = String(ctx.now() + REPLACED_SECRET_KEPT_MS);
        }
      }
      await this.store.save(stack, Object.fromEntries(added.map(({ environment, changes }) => [environment, changes])));
    } catch (error) {
      ctx.logger.error("Pay.com keys could not be stored in the deployment", { error: error instanceof Error ? error : String(error) });
      for (const { environment, changes } of added) {
        await this.retire(environment, { apiKey: changes.apiKey ?? "", webhookEndpointId: changes.webhookEndpointId ?? "", keySite: site });
      }
      return false;
    }
    for (const { environment, current, changes, client } of added) {
      if (current.apiKey !== "" && current.apiKey !== changes.apiKey) {
        await this.retire(environment, current);
      }
      try {
        await this.methods.refresh(environment, client);
      } catch (error) {
        ctx.logger.warning("Could not read the Pay.com account's payment methods", { environment, error: error instanceof Error ? error : String(error) });
      }
    }
    return true;
  }
  /** Revoke a key and delete its endpoint, only where it was connected; a copy only forgets it. */
  async retire(environment, credentials2) {
    const { ctx } = this;
    if (credentials2.apiKey === "" || credentials2.keySite !== "" && credentials2.keySite !== thisSite(ctx.config)) {
      return;
    }
    const stack = ctx.config.stack;
    try {
      if (credentials2.webhookEndpointId !== "") {
        const client = new PayComClient(this.payTransport, credentials2.apiKey, stack.apiBaseUrl(environment), `pay-com-commercetools/${CONNECTOR_VERSION}`);
        await client.deleteWebhookEndpoint(credentials2.webhookEndpointId, `delete-${credentials2.webhookEndpointId}`);
      }
      await this.client().revoke(credentials2.apiKey);
    } catch (error) {
      ctx.logger.warning("Pay.com replaced key not fully retired", { environment, error: error instanceof Error ? error : String(error) });
    }
  }
  available() {
    return connectAvailable(this.ctx.config);
  }
  secureService() {
    try {
      const url = new URL(this.ctx.config.serviceUrl);
      return url.protocol === "https:" || isLocalHost(url.hostname);
    } catch {
      return false;
    }
  }
  client() {
    const stack = this.ctx.config.stack;
    return new ConnectClient(this.umTransport, new ConnectEndpoints(connectIssuerOverride(this.ctx.config) ?? stack.issuer()), stack, `pay-com-commercetools/${CONNECTOR_VERSION}`);
  }
};
function stateKey(state) {
  return createHash4("sha256").update(state).digest("hex");
}

// src/connector/account-methods.ts
var STATE_KEY = "account-methods";
var DAILY_KEY = "daily-refresh";
var CACHE_MS = 3e4;
var RETRY_MS = 5 * 6e4;
var DAY_MS = 24 * 60 * 6e4;
var CustomObjectMethodsStore = class {
  constructor(ct, now) {
    this.ct = ct;
    this.now = now;
  }
  cached = null;
  async load() {
    if (this.cached && this.now() - this.cached.at < CACHE_MS) {
      return this.cached.value;
    }
    const found = await this.ct.getCustomObject(CONTAINERS.methods, STATE_KEY);
    const value = found && isJson(found.value) ? found.value : {};
    this.cached = { at: this.now(), value };
    return value;
  }
  async save(state) {
    const base2 = this.cached?.value ?? {};
    for (let attempt = 0; ; attempt++) {
      const current = await this.ct.getCustomObject(CONTAINERS.methods, STATE_KEY);
      const merged = merge(current && isJson(current.value) ? current.value : {}, base2, state);
      try {
        await this.ct.putCustomObject(CONTAINERS.methods, STATE_KEY, merged, current?.version ?? 0);
        this.cached = { at: this.now(), value: merged };
        return;
      } catch (error) {
        if (!(error instanceof CtError && error.isConcurrentModification()) || attempt >= 2) {
          throw error;
        }
      }
    }
  }
  /** Read the stored object again next time. */
  expire() {
    this.cached = null;
  }
};
var AccountPaymentMethods = class {
  constructor(ct, config, clientFor, logger, now) {
    this.ct = ct;
    this.config = config;
    this.clientFor = clientFor;
    this.logger = logger;
    this.now = now;
    this.store = new CustomObjectMethodsStore(ct, now);
    this.core = new AccountMethods(this.store, config.stack, logger, () => Math.floor(now() / 1e3));
  }
  store;
  core;
  tried = /* @__PURE__ */ new Map();
  /** The options of the active environment's checkout, in order: the card, each method of the account (the wallets first), and the rest. */
  async options() {
    await this.ensure();
    const types = [CARD, ...await this.core.offered(this.config.environment), OTHER];
    return types.map((type) => ({ type, name: methodName(type) }));
  }
  /** The components commercetools Checkout lists: one per method of the account, and the wallets as express. */
  async components() {
    await this.ensure();
    const offered = await this.core.offered(this.config.environment);
    return {
      dropins: [{ type: "embedded" }],
      components: [CARD, ...offered].map((type) => ({ type })),
      express: offered.filter(isWallet).map((type) => ({ type }))
    };
  }
  async view() {
    await this.ensure();
    const environment = this.config.environment;
    const [types, readAt, error] = await Promise.all([this.core.types(environment), this.core.readAt(environment), this.core.lastErrorMessage(environment)]);
    return {
      stack: this.config.stack.name,
      environment,
      methods: types === null ? null : types.map((type) => ({ type, name: methodName(type) })),
      readAt: readAt > 0 ? new Date(readAt * 1e3).toISOString() : null,
      error,
      noKey: noKey(this.config)?.message ?? null
    };
  }
  /** Read an environment's list, with its key or the one given (a key just connected). Whether it was read. */
  async refresh(environment, client) {
    const reader = client ?? (hasKey(this.config, environment) ? this.clientFor(environment) : null);
    if (!reader) {
      return false;
    }
    this.store.expire();
    this.tried.set(environment, this.now());
    return this.core.refresh(environment, reader);
  }
  /** The job: once a day, every environment with a key. Whether this run read them. */
  async daily() {
    if (!await this.claimDay()) {
      return false;
    }
    for (const environment of ENVIRONMENTS) {
      try {
        await this.refresh(environment);
      } catch (error) {
        this.logger.warning("Could not read the Pay.com account's payment methods", { environment, error: error instanceof Error ? error : String(error) });
      }
    }
    return true;
  }
  async forget(environment) {
    this.store.expire();
    await this.core.forget(environment);
  }
  /** The active environment has a key but no list: read it (after Connect's redeploy, or a key entered by hand). */
  async ensure() {
    const environment = this.config.environment;
    if (!hasKey(this.config, environment) || await this.core.types(environment) !== null) {
      return;
    }
    const last = this.tried.get(environment);
    if (last !== void 0 && this.now() - last < RETRY_MS) {
      return;
    }
    try {
      await this.refresh(environment);
    } catch (error) {
      this.logger.warning("Could not store the Pay.com account's payment methods", { environment, error: error instanceof Error ? error : String(error) });
    }
  }
  /** Take today's refresh: the first instance to move the shared timestamp a day on runs it. */
  async claimDay() {
    const current = await this.ct.getCustomObject(CONTAINERS.methods, DAILY_KEY);
    const at = typeof current?.value.at === "number" ? current.value.at : 0;
    if (this.now() - at < DAY_MS) {
      return false;
    }
    try {
      await this.ct.putCustomObject(CONTAINERS.methods, DAILY_KEY, { at: this.now() }, current?.version ?? 0);
      return true;
    } catch (error) {
      if (error instanceof CtError && error.isConcurrentModification()) {
        return false;
      }
      throw error;
    }
  }
};
function merge(current, base2, next) {
  const merged = { ...current };
  for (const part of ["lists", "errors"]) {
    const before = isJson(base2[part]) ? base2[part] : {};
    const after = isJson(next[part]) ? next[part] : {};
    const into = isJson(current[part]) ? { ...current[part] } : {};
    for (const slot of /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[slot]) === JSON.stringify(after[slot])) {
        continue;
      }
      if (slot in after) {
        into[slot] = after[slot];
      } else {
        delete into[slot];
      }
    }
    merged[part] = into;
  }
  const known = (state) => Array.isArray(state["known"]) ? state["known"] : [];
  merged["known"] = [.../* @__PURE__ */ new Set([...known(current), ...known(next)])];
  return merged;
}

// src/connector/add-card.ts
import { randomBytes as randomBytes3, randomUUID as randomUUID5 } from "node:crypto";

// src/connector/saved-cards.ts
import { randomUUID as randomUUID4 } from "node:crypto";
var SYNC_MS = 10 * 6e4;
function view(method) {
  const fields = method.custom?.fields ?? {};
  return {
    id: method.id,
    brand: String(fields["brand"] ?? ""),
    last4: String(fields["last4"] ?? ""),
    expMonth: String(fields["expMonth"] ?? ""),
    expYear: String(fields["expYear"] ?? ""),
    wallet: typeof fields["wallet"] === "string" && fields["wallet"] !== "" ? fields["wallet"] : null,
    isDefault: method.default === true
  };
}
var SavedCards = class {
  constructor(ct, config, pay, logger, now = () => Date.now()) {
    this.ct = ct;
    this.config = config;
    this.pay = pay;
    this.logger = logger;
    this.now = now;
  }
  checkedAt = /* @__PURE__ */ new Map();
  /** The customer's reference, created on first use. */
  async customerReference(customerId) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const customer = await this.ct.getCustomer(customerId);
      const existing = customer.custom?.fields[CUSTOMER_REFERENCE_FIELD];
      if (typeof existing === "string" && existing !== "") {
        return existing;
      }
      const reference = `ct-cust-${randomUUID4()}`;
      const actions = customer.custom ? [{ action: "setCustomField", name: CUSTOMER_REFERENCE_FIELD, value: reference }] : [{ action: "setCustomType", type: { typeId: "type", key: CUSTOMER_TYPE_KEY }, fields: { [CUSTOMER_REFERENCE_FIELD]: reference } }];
      if (customer.custom) {
        await ensureCustomerField(this.ct, customer.custom.type.id);
      }
      try {
        await this.ct.updateCustomer(customer.id, customer.version, actions);
        return reference;
      } catch (error) {
        if (!(error instanceof CtError && error.isConcurrentModification())) {
          throw error;
        }
      }
    }
    throw new HttpError(409, "customer_changed", "Please try again.");
  }
  async list(cart) {
    if (!this.config.savedCards || !cart.customerId) {
      return [];
    }
    return (await this.sync(cart.customerId)).map(view);
  }
  /**
   * The customer's cards in this environment, without the ones Pay.com no longer has (deleted in
   * the dashboard, expired there): those are removed here only. Checked against
   * GET /customers/:ref/payment_methods at most every ten minutes per customer; an error, or an
   * empty answer (Pay.com may not know the customer in this environment), keeps the list.
   */
  async sync(customerId) {
    const stored = await this.shown(customerId);
    const key = `${accountOf(this.config)} ${customerId}`;
    const checked = this.checkedAt.get(key);
    if (stored.length === 0 || checked !== void 0 && this.now() - checked < SYNC_MS) {
      return stored;
    }
    let listed2;
    try {
      listed2 = await this.pay().listCustomerPaymentMethods(await this.customerReference(customerId));
    } catch (error) {
      this.logger.warning("Pay.com saved cards not checked", { error: error instanceof Error ? error : String(error) });
      return stored;
    }
    this.checkedAt.set(key, this.now());
    if (listed2.length === 0) {
      return stored;
    }
    const atPayCom = new Set(listed2.map((item) => String(item["id"] ?? "")));
    const kept = [];
    for (const method of stored) {
      if (atPayCom.has(method.token?.value ?? "")) {
        kept.push(method);
      } else {
        await this.ct.deletePaymentMethod(method.id, method.version).catch(() => void 0);
      }
    }
    return kept;
  }
  /** Forget when a customer was last checked, so the next list asks Pay.com again (a card was added). */
  forgetSync(customerId) {
    this.checkedAt.delete(`${accountOf(this.config)} ${customerId}`);
  }
  /** The Pay.com token of one of the cart's customer's cards in this environment, or a 404. */
  async tokenFor(cart, storedId) {
    if (!cart.customerId) {
      throw new HttpError(403, "not_signed_in", "Sign in to pay with a saved card.");
    }
    const method = (await this.shown(cart.customerId)).find((candidate) => candidate.id === storedId);
    const token2 = method?.token?.value ?? "";
    if (!method || !/^pm_[A-Za-z0-9_]+$/.test(token2)) {
      throw new HttpError(404, "card_not_found", "That saved card is not available.");
    }
    return { token: token2, method };
  }
  async remove(cart, storedId) {
    const { token: token2, method } = await this.tokenFor(cart, storedId);
    await this.ct.deletePaymentMethod(method.id, method.version);
    try {
      await this.pay().deletePaymentMethod(token2, `delete-${method.id}`);
    } catch (error) {
      this.logger.warning("Pay.com card could not be deleted at Pay.com", { stored_method_id: method.id, error: error instanceof Error ? error : String(error) });
    }
  }
  /**
   * After a payment that saved the card (setup_future_usage: the shopper's consent, or a Recurring
   * Order's card): keep it as a stored payment method of the customer the session was made for.
   * Returns its id.
   */
  async saveFromSession(customerId, expectedReference, session, recurring = false, account = "") {
    const saved = sessionSavedMethod(session);
    if (!saved || !customerId || !this.config.savedCards && !recurring || session.customerReferenceId !== expectedReference) {
      return null;
    }
    return (await (recurring ? this.storeForRecurring(customerId, saved, account) : this.store(customerId, saved, { account }))).id;
  }
  /**
   * A Recurring Order's card, for its later cycles: saved cards on or off, as WooCommerce saves a
   * subscription's. With saved cards off it stays out of the shopper's saved cards.
   */
  storeForRecurring(customerId, saved, account = "") {
    return this.store(customerId, saved, { recurringOnly: !this.config.savedCards, account });
  }
  /**
   * Keep a card Pay.com saved for the customer (read from the API: a payment's or a setup
   * session's answer, never the browser's) as a stored payment method, once: a payment with a card
   * saved before reports it as saved again. `account`: where the card was saved, when the shop may
   * have changed its environment since.
   */
  async store(customerId, saved, options = {}) {
    const account = options.account || accountOf(this.config);
    const existing = (await this.stored(customerId, account)).find((method2) => method2.token?.value === saved.id);
    if (existing) {
      return existing;
    }
    const method = await this.ct.createPaymentMethod({
      customer: { typeId: "customer", id: customerId },
      method: saved.type || "card",
      paymentInterface: PAYMENT_INTERFACE,
      interfaceAccount: account,
      token: { value: saved.id },
      paymentMethodStatus: "Active",
      custom: {
        type: { typeId: "type", key: PAYMENT_METHOD_TYPE_KEY },
        fields: {
          brand: saved.brand,
          last4: saved.last4,
          expMonth: saved.expMonth,
          expYear: saved.expYear,
          ...saved.wallet !== null && { wallet: saved.wallet },
          ...options.recurringOnly === true && { [RECURRING_ONLY_FIELD]: true }
        }
      }
    });
    this.forgetSync(customerId);
    return method;
  }
  /** A stored card from Pay.com's own record, for a token commercetools didn't have yet. */
  describe(paymentMethod) {
    return savedMethodFromPaymentMethod(paymentMethod);
  }
  /** The customer's saved cards in this environment: without those kept only for a Recurring Order. */
  async shown(customerId) {
    return (await this.stored(customerId)).filter((method) => method.custom?.fields[RECURRING_ONLY_FIELD] !== true);
  }
  async stored(customerId, account = accountOf(this.config)) {
    const found = await this.ct.queryPaymentMethods([
      `customer(id=${lit(customerId)})`,
      `paymentInterface=${lit(PAYMENT_INTERFACE)}`,
      `interfaceAccount=${lit(account)}`
    ]);
    return found.results;
  }
};

// src/connector/add-card.ts
var SETUP_MS = SessionLifetime.MINUTES * 6e4;
var AddCard = class {
  constructor(ctx) {
    this.ctx = ctx;
  }
  async start(shopper, visitor) {
    const { ctx } = this;
    const customerId = await this.signedIn(shopper);
    if (!await ctx.rateLimit.take(visitor) || !await ctx.rateLimit.take(`customer ${customerId}`)) {
      throw new HttpError(429, "too_many_sessions", "Too many attempts. Please wait a few minutes and try again.");
    }
    const customerReference = await ctx.cards.customerReference(customerId);
    const setupToken = randomBytes3(30).toString("base64url");
    const session = await ctx.pay().createSetupSession(
      {
        customer_reference_id: customerReference,
        setup_future_usage: "off_session",
        return_url: `${ctx.config.serviceUrl}/saved-cards/return?t=${setupToken}`,
        metadata: { source: "commercetools", purpose: "add_card", project: ctx.config.ct.projectKey, site: ctx.config.serviceUrl, plugin_version: CONNECTOR_VERSION }
      },
      randomUUID5()
    );
    if (!session.clientSecret) {
      throw new HttpError(502, "no_client_secret", "Pay.com did not answer as expected. Please try again.");
    }
    const returnTo = typeof shopper.metadata["merchantReturnUrl"] === "string" && safeUrl(shopper.metadata["merchantReturnUrl"]) ? shopper.metadata["merchantReturnUrl"] : void 0;
    const record = {
      setupSessionId: session.id,
      customerId,
      customerReference,
      account: accountOf(ctx.config),
      ...returnTo !== void 0 && { merchantReturnUrl: returnTo },
      expiresAt: ctx.now() + SETUP_MS
    };
    await ctx.ct.putCustomObject(CONTAINERS.setups, hashToken(setupToken), record, 0);
    const { config } = ctx;
    return { setupSessionId: session.id, clientSecret: session.clientSecret, setupToken, sdkUrl: config.sdkUrl || config.stack.sdkUrl(config.environment), environment: config.environment };
  }
  /** The drop-in saved the card without leaving the page: the same signed-in customer completes it. */
  async complete(shopper, body) {
    const customerId = await this.signedIn(shopper);
    const found = await this.record(body["setupToken"]);
    if (!found || found.value.customerId !== customerId) {
      throw new HttpError(404, "setup_not_found", "Please enter your card details again.");
    }
    return { savedCard: await this.finish(found) };
  }
  /** A redirect (3-D Secure) brings the browser back with the token: finish, then back to the storefront. */
  async returnFrom(tokenValue) {
    const { ctx } = this;
    const found = await this.record(tokenValue);
    if (!found) {
      return withQuery(ctx.config.merchantReturnUrl, { cardSaved: "unknown" });
    }
    const back = found.value.merchantReturnUrl ?? ctx.config.merchantReturnUrl;
    try {
      await this.finish(found);
      return withQuery(back, { cardSaved: "succeeded" });
    } catch (error) {
      if (error instanceof HttpError) {
        return withQuery(back, { cardSaved: error.code === "setup_open" ? "open" : "failed" });
      }
      ctx.logger.error("Pay.com card could not be read back", { error: error instanceof Error ? error : String(error) });
      return withQuery(back, { cardSaved: "unknown" });
    }
  }
  async finish(found) {
    const { ctx } = this;
    const record = found.value;
    if (record.account !== accountOf(ctx.config)) {
      throw new HttpError(409, "environment_changed", "Pay.com's environment changed. Please add the card again.");
    }
    let session;
    try {
      session = await ctx.pay().getSetupSession(record.setupSessionId);
    } catch (error) {
      if (error instanceof ApiError && error.httpStatus === 404) {
        throw new HttpError(404, "setup_not_found", "Please enter your card details again.");
      }
      throw error;
    }
    const reference = await ctx.cards.customerReference(record.customerId);
    if (session.id !== record.setupSessionId || session.customerReferenceId !== record.customerReference || reference !== record.customerReference) {
      ctx.logger.error("Pay.com setup session does not belong to the customer", { setup_session_id: record.setupSessionId });
      throw new HttpError(403, "setup_mismatch", "This card can't be added. Please try again.");
    }
    if (session.status === "failed") {
      throw new HttpError(400, "card_not_saved", redactText(session.failureReason ?? "The card could not be saved."));
    }
    const saved = setupSavedMethod(session);
    if (!saved) {
      throw new HttpError(409, "setup_open", "The card has not been saved yet. Please finish entering it.");
    }
    const method = await ctx.cards.store(record.customerId, saved);
    await ctx.ct.deleteCustomObject(CONTAINERS.setups, found.key, found.version).catch((error) => {
      if (!(error instanceof CtError && (error.isConcurrentModification() || error.isNotFound()))) {
        throw error;
      }
    });
    ctx.logger.info("Pay.com card added from the account", { stored_method_id: method.id });
    return view(method);
  }
  async record(tokenValue) {
    if (typeof tokenValue !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(tokenValue)) {
      return null;
    }
    const found = await this.ctx.ct.getCustomObject(CONTAINERS.setups, hashToken(tokenValue));
    if (!found || found.value.expiresAt < this.ctx.now()) {
      return null;
    }
    return { key: found.key, version: found.version, value: found.value };
  }
  async signedIn(shopper) {
    if (!this.ctx.config.savedCards) {
      throw new HttpError(409, "saved_cards_off", "Saved cards are turned off.");
    }
    const cart = await this.ctx.ct.getCart(shopper.cartId);
    if (!cart.customerId) {
      throw new HttpError(403, "not_signed_in", "Sign in to add a card.");
    }
    return cart.customerId;
  }
};

// src/connector/auth/auth.ts
import { createHash as createHash5, createPublicKey, createVerify } from "node:crypto";
var SessionAuth = class {
  constructor(ct, serviceUrl) {
    this.ct = ct;
    this.serviceUrl = serviceUrl;
  }
  async verify(request) {
    const sessionId = request.headers["x-session-id"] ?? "";
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(sessionId)) {
      throw new HttpError(401, "session_required", "This request needs a commercetools session.");
    }
    const session = await this.ct.getSession(sessionId);
    const cartId = session?.activeCart?.cartRef.id;
    if (!session || session.state !== "ACTIVE" || !cartId) {
      throw new HttpError(401, "session_invalid", "The checkout session has expired. Please reload the page.");
    }
    const metadata = session.metadata ?? {};
    const processorUrl = typeof metadata["processorUrl"] === "string" ? metadata["processorUrl"] : "";
    if (processorUrl !== "" && this.serviceUrl !== "" && origin(processorUrl) !== origin(this.serviceUrl)) {
      throw new HttpError(401, "session_invalid", "The checkout session is not for Pay.com.");
    }
    return { sessionId, cartId, metadata };
  }
};
var MerchantCenterAuth = class {
  constructor(jwksUrl, issuer, projectKey, serviceUrl, appEntryPoint, fetchImpl = fetch, now = () => Date.now()) {
    this.jwksUrl = jwksUrl;
    this.issuer = issuer;
    this.projectKey = projectKey;
    this.serviceUrl = serviceUrl;
    this.fetchImpl = fetchImpl;
    this.now = now;
    const names = mcAppPermissions(appEntryPoint);
    this.permissions = { view: `can${names.view}`, manage: `can${names.manage}` };
  }
  keys = null;
  permissions;
  async verify(request, access) {
    const token2 = bearer(request);
    const [head, body, signature] = token2.split(".");
    if (!head || !body || !signature) {
      throw unauthorized();
    }
    const header = decodePart(head);
    const claims = decodePart(body);
    if (header["alg"] !== "RS256") {
      throw unauthorized();
    }
    const key = (await this.jwks()).find((candidate) => candidate.kid === header["kid"]);
    if (!key) {
      throw unauthorized();
    }
    const verified = createVerify("RSA-SHA256").update(`${head}.${body}`).verify(createPublicKey({ key, format: "jwk" }), Buffer.from(signature, "base64url"));
    if (!verified) {
      throw unauthorized();
    }
    const audiences = Array.isArray(claims["aud"]) ? claims["aud"] : [claims["aud"]];
    const exact = audienceFor(this.serviceUrl, request.path);
    const accepted2 = access ? [exact] : [exact, origin(this.serviceUrl)];
    if (claims["iss"] !== this.issuer || claims["type"] !== "exchange" || typeof claims["exp"] !== "number" || claims["exp"] * 1e3 <= this.now() || !audiences.some((aud) => typeof aud === "string" && aud !== "" && accepted2.includes(aud.replace(/\/+$/, ""))) || claims[`${this.issuer}/claims/project_key`] !== this.projectKey || typeof claims["sub"] !== "string" || claims["sub"] === "") {
      throw unauthorized();
    }
    const granted = claims[`${this.issuer}/claims/user_permissions`];
    const permissions = Array.isArray(granted) ? granted.filter((p) => typeof p === "string") : [];
    if (access) {
      const needed = access === "manage" ? [this.permissions.manage] : [this.permissions.view, this.permissions.manage];
      if (!needed.some((permission) => permissions.includes(permission))) {
        throw new HttpError(403, "forbidden", access === "manage" ? "This needs the Pay.com application's Manage permission." : "This needs the Pay.com application's View permission.");
      }
    }
    return { userId: claims["sub"], permissions };
  }
  async jwks() {
    if (this.keys && this.now() - this.keys.at < 10 * 6e4) {
      return this.keys.keys;
    }
    let keys = [];
    try {
      const response = await this.fetchImpl(this.jwksUrl, { signal: AbortSignal.timeout(1e4) });
      const body = response.ok ? await response.json() : {};
      keys = Array.isArray(body.keys) ? body.keys : [];
    } catch {
    }
    if (keys.length === 0) {
      return this.keys?.keys ?? [];
    }
    this.keys = { at: this.now(), keys };
    return keys;
  }
};
var OAuthAuth = class {
  constructor(ct, projectKey, now = () => Date.now()) {
    this.ct = ct;
    this.projectKey = projectKey;
    this.now = now;
  }
  cache = /* @__PURE__ */ new Map();
  async verify(request, anyOf) {
    const token2 = bearer(request);
    const id = createHash5("sha256").update(token2).digest("hex");
    let cached = this.cache.get(id);
    if (!cached || this.now() - cached.at > 6e4) {
      const introspected = await this.ct.introspect(token2);
      if (!introspected.active) {
        throw unauthorized();
      }
      cached = { at: this.now(), scopes: introspected.scope.split(" ") };
      this.cache.set(id, cached);
    }
    const scopes = cached.scopes;
    if (!anyOf.some((scope) => scopes.includes(`${scope}:${this.projectKey}`))) {
      throw new HttpError(403, "forbidden", "The token may not do this.");
    }
  }
};
async function adminOrScope(request, mc, oauth, scopes, access) {
  try {
    return (await mc.verify(request, access)).userId;
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 401) {
      throw error;
    }
  }
  await oauth.verify(request, scopes);
  return "api";
}
function bearer(request) {
  const header = request.headers["authorization"] ?? "";
  const match2 = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match2) {
    throw unauthorized();
  }
  return match2[1];
}
function decodePart(part) {
  try {
    const value = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}
function unauthorized() {
  return new HttpError(401, "unauthorized", "Sign in again.");
}
function audienceFor(serviceUrl, path) {
  try {
    const base2 = new URL(serviceUrl);
    const url = new URL(`${base2.origin}${base2.pathname.replace(/\/+$/, "")}${path}`);
    return url.pathname === "/" ? url.origin : `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}
function origin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

// src/connector/events.ts
var Events = class {
  constructor(ctx, modifications, review) {
    this.ctx = ctx;
    this.modifications = modifications;
    this.review = review;
  }
  /** A Pub/Sub push (base64 message data; Connect on Google Cloud), an SNS notification (JSON in Message; on AWS), or the message itself. */
  static decode(rawBody) {
    try {
      const body = JSON.parse(rawBody);
      const message2 = body["message"];
      const inner = message2 && typeof message2.data === "string" ? Buffer.from(message2.data, "base64").toString("utf8") : typeof body["Message"] === "string" ? body["Message"] : null;
      const decoded = inner !== null ? JSON.parse(inner) : body;
      return typeof decoded["type"] === "string" && decoded["resource"] && typeof decoded["resource"] === "object" ? decoded : null;
    } catch {
      return null;
    }
  }
  async handle(message2) {
    switch (message2.type) {
      case "OrderShipmentStateChanged":
        return this.ctx.config.captureOn.includes(String(message2["shipmentState"])) ? this.captureForOrder(message2.resource.id) : "ignored";
      case "OrderStateChanged":
        if (message2["orderState"] === "Cancelled") {
          return this.cancelForOrder(message2.resource.id);
        }
        return message2["orderState"] === "Complete" && this.ctx.config.captureOn.includes("Complete") ? this.captureForOrder(message2.resource.id) : "ignored";
      case "PaymentTransactionAdded":
        return this.transactionAdded(message2);
      case "PaymentStatusStateTransition":
        return this.reviewDecision(message2);
      default:
        return "ignored";
    }
  }
  async captureForOrder(orderId) {
    const payment = await this.paymentOf(orderId);
    if (!payment || this.ctx.payments.state(payment) !== "authorized") {
      return "ignored";
    }
    return `capture_${await this.modifications.captureFulfilled(payment.id)}`;
  }
  async cancelForOrder(orderId) {
    const payment = await this.paymentOf(orderId);
    if (!payment || !["pending", "authorized", "review"].includes(this.ctx.payments.state(payment))) {
      return "ignored";
    }
    return this.decided(payment, "cancel", async () => this.modifications.cancel(payment.id));
  }
  async transactionAdded(message2) {
    const transaction = message2["transaction"];
    if (!transaction?.id || transaction.state !== "Initial") {
      return "ignored";
    }
    const payment = await this.ctx.payments.byId(message2.resource.id);
    if (!payment) {
      return "ignored";
    }
    switch (transaction.type) {
      case "Charge":
        return `capture_${await this.modifications.capture(payment.id, transaction.amount ?? null, transaction.id)}`;
      case "Refund":
        return `refund_${await this.modifications.refund(payment.id, transaction.amount ?? null, transaction.id)}`;
      case "CancelAuthorization":
        return `cancel_${await this.modifications.cancel(payment.id, transaction.id)}`;
      default:
        return "ignored";
    }
  }
  async reviewDecision(message2) {
    const state = message2["state"];
    if (!state?.id) {
      return "ignored";
    }
    const key = (await this.ctx.ct.getById("states", state.id)).key;
    if (key !== REVIEW_ACCEPTED_STATE && key !== REVIEW_DENIED_STATE) {
      return "ignored";
    }
    const payment = await this.ctx.payments.byId(message2.resource.id);
    if (!payment || this.ctx.payments.state(payment) !== "review") {
      return "ignored";
    }
    return this.decided(payment, "review", async () => (await this.review.decide(payment.id, key === REVIEW_ACCEPTED_STATE ? "accept" : "deny", "Merchant Center")).state);
  }
  /**
   * What a merchant asked for that Pay.com refuses, or can't confirm, is told on the Payment. The
   * message must not come again for it: a refund that may have been made would be sent once more.
   */
  async decided(payment, what, run) {
    try {
      return `${what}_${await run()}`;
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409 || error.code === "payment_in_flight") {
        throw error;
      }
      await this.ctx.payments.update(payment, () => [...this.ctx.payments.status(error.code, error.message), this.ctx.payments.note(error.message)]);
      return `${what}_${error.code}`;
    }
  }
  async paymentOf(orderId) {
    const order = await this.ctx.ct.getOrder(orderId);
    for (const ref of order.paymentInfo?.payments ?? []) {
      const payment = await this.ctx.payments.byId(ref.id);
      if (payment && this.ctx.payments.text(payment, F.orderId) === order.id) {
        return payment;
      }
    }
    return null;
  }
};

// src/connector/express.ts
var WALLET_FIELDS = [
  "email",
  "customerEmail",
  "phone",
  "name",
  "firstName",
  "lastName",
  "billingAddress",
  "shippingAddress",
  "streetName",
  "streetNumber",
  "additionalStreetInfo",
  "postalCode",
  "city",
  "state",
  "region",
  "country",
  "shippingMethod"
];
var TYPE_CACHE_MS = 5 * 6e4;
var CART_SETTINGS = ["country", "locale", "taxMode", "taxRoundingMode", "taxCalculationMode", "priceRoundingMode", "inventoryMode"];
var Express = class {
  constructor(ctx, checkout) {
    this.ctx = ctx;
    this.checkout = checkout;
  }
  types = /* @__PURE__ */ new Map();
  /**
   * Whether express buttons show on the cart, on product pages and at the top of the checkout, as
   * the storefront and the enabler read it (GET /operations/config): off in the settings, or
   * hidden because the checkout needs a field the wallet sheet can't fill. Those are the storefront's required fields
   * (PAY_COM_EXPRESS_REQUIRED_FIELDS or the Merchant Center application) beyond what wallets
   * share, and on a product page the required custom fields of the shopper's cart's type, which
   * the product's own cart can't carry. Fields the shop fills another way are listed as fillable.
   */
  async availability(shopper) {
    const cart = await this.ctx.ct.getCart(shopper.cartId);
    const own = this.unfillable([]);
    const unfillable = { cart: own, product: this.unfillable(await this.requiredCustomFields(cart)), checkout: own };
    return {
      cart: this.ctx.config.expressCart && unfillable.cart.length === 0,
      product: this.ctx.config.expressProduct && unfillable.product.length === 0,
      checkout: this.ctx.config.expressCheckout && unfillable.checkout.length === 0,
      unfillableFields: unfillable
    };
  }
  async session(shopper, body, visitor) {
    const location = body["product"] !== void 0 && body["product"] !== null ? "product" : body["location"] === "checkout" ? "checkout" : "cart";
    const on = { cart: this.ctx.config.expressCart, product: this.ctx.config.expressProduct, checkout: this.ctx.config.expressCheckout };
    if (!on[location]) {
      throw new HttpError(409, "express_off", "Express checkout is turned off here.");
    }
    const missing = (await this.availability(shopper)).unfillableFields[location];
    if (missing.length > 0) {
      throw new HttpError(409, "express_unavailable", "Express checkout is not available for this checkout: it needs details the wallet does not share.", { fields: missing });
    }
    const cart = await this.cartFor(shopper, body);
    const view2 = await this.checkout.session({ ...shopper, cartId: cart.id }, `express ${visitor}`);
    if (view2.setup) {
      throw new HttpError(409, "express_off", "A subscription that starts free is set up at checkout.");
    }
    const ships = shipsAnything(shopper);
    return { ...view2, quote: await this.quoteFor(await this.ctx.ct.getCart(cart.id), void 0, ships), request: this.request(ships) };
  }
  async quote(shopper, body) {
    let cart = await this.cartFor(shopper, body);
    const ships = shipsAnything(shopper);
    const address2 = addressOf(body["address"]);
    const optionId = typeof body["shippingOptionId"] === "string" ? body["shippingOptionId"] : void 0;
    if (isHeld(cart)) {
      if ((!address2?.country || isWithin(cart.shippingAddress, address2)) && (!optionId || optionId === cart.shippingInfo?.shippingMethod?.id)) {
        return this.quoteFor(cart, void 0, ships);
      }
      if (await this.checkout.reopen(cart)) {
        throw new HttpError(409, "cart_ordered", "This cart was already ordered.");
      }
      cart = await this.ctx.ct.getCart(cart.id);
    }
    if (address2?.country) {
      cart = await this.update(cart, [{ action: "setShippingAddress", address: ctAddress(address2, {}) }]);
    }
    return this.quoteFor(cart, optionId, ships);
  }
  async place(shopper, body, visitor) {
    const sessionId = typeof body["sessionId"] === "string" ? body["sessionId"] : "";
    const ships = shipsAnything(shopper);
    let cart = await this.cartFor(shopper, body, sessionId);
    const payer = body["payer"] && typeof body["payer"] === "object" ? body["payer"] : {};
    const shared = addressOf(payer.shippingAddress);
    const billing = addressOf(payer.billingAddress) ?? shared;
    const shipping = shared ?? (ships ? null : billing);
    if (!payer.email || !billing?.country) {
      throw new HttpError(400, "payer_incomplete", "The wallet did not share an email address and a billing address.");
    }
    if (this.request().phone && (typeof payer.phone !== "string" || payer.phone.trim() === "")) {
      throw new HttpError(400, "payer_incomplete", "The wallet did not share a phone number.");
    }
    const wanted = { email: payer.email, billing: ctAddress(billing, payer), shipping: shipping?.country ? ctAddress(shipping, payer) : null, option: ships ? payer.shippingOption?.id : void 0 };
    if (cart.cartState !== "Ordered" && !(isHeld(cart) && isFilledWith(cart, wanted))) {
      if (isHeld(cart)) {
        const paid = await this.checkout.reopen(cart);
        if (paid) {
          return paid;
        }
        cart = await this.ctx.ct.getCart(cart.id);
      }
      cart = await this.update(cart, [
        { action: "setCustomerEmail", email: wanted.email },
        { action: "setBillingAddress", address: wanted.billing },
        ...wanted.shipping ? [{ action: "setShippingAddress", address: wanted.shipping }] : []
      ]);
      if (wanted.option) {
        cart = await this.update(cart, [{ action: "setShippingMethod", shippingMethod: { typeId: "shipping-method", id: wanted.option } }]);
      } else if (ships && cart.shippingAddress && !cart.shippingInfo) {
        await this.quoteFor(cart, void 0, ships);
        cart = await this.ctx.ct.getCart(cart.id);
      }
    }
    const { futureOrderNumber, ...metadata } = shopper.metadata;
    const reserved = cart.id === shopper.cartId && futureOrderNumber !== void 0 ? { futureOrderNumber } : {};
    return this.checkout.attach({ ...shopper, cartId: cart.id, metadata: { ...metadata, ...reserved, payComExpress: true } }, { sessionId, total: body["total"] }, `express ${visitor}`);
  }
  /**
   * What the sheet asks for: the phone where the checkout requires one and the shop doesn't fill
   * it another way, as WooCommerce asks for it wherever its checkout has the field. Without
   * asking, the sheet shares no phone. No shipping when the shop says that nothing ships.
   */
  request(ships = true) {
    const isPhone = (name) => name.replace(/^custom\./i, "").toLowerCase() === "phone";
    const phone2 = this.ctx.config.expressRequiredFields.some(isPhone) && !this.ctx.config.expressFillableFields.some(isPhone);
    return { shipping: ships, email: true, phone: phone2 };
  }
  /** Required fields the sheet can't fill: the configured ones and `extra`, less the wallet's and the shop's. */
  unfillable(extra) {
    const fillable = new Set([...WALLET_FIELDS, ...this.ctx.config.expressFillableFields].map((name) => name.toLowerCase()));
    const filled = (name) => fillable.has(name.toLowerCase()) || fillable.has(name.replace(/^custom\./i, "").toLowerCase()) || fillable.has(`custom.${name}`.toLowerCase());
    return [.../* @__PURE__ */ new Set([...this.ctx.config.expressRequiredFields, ...extra])].filter((name) => !filled(name));
  }
  /** custom.<name> for each required field of the cart's custom type (a product page's cart has none). */
  async requiredCustomFields(cart) {
    const typeId = cart.custom?.type.id;
    if (!typeId) {
      return [];
    }
    const cached = this.types.get(typeId);
    if (cached && this.ctx.now() - cached.at < TYPE_CACHE_MS) {
      return cached.required;
    }
    let required = [];
    try {
      const type = await this.ctx.ct.getById("types", typeId);
      required = (type.fieldDefinitions ?? []).filter((def) => def.required === true).map((def) => `custom.${def.name}`);
    } catch (error) {
      this.ctx.logger.warning("Pay.com could not read the cart's type", { error: error instanceof Error ? error : String(error) });
    }
    this.types.set(typeId, { at: this.ctx.now(), required });
    return required;
  }
  /**
   * The cart the buttons pay: the shopper's, or the product pages' own, holding that product.
   * shownSession: the session the buttons are on, to find the cart again once it was ordered.
   */
  async cartFor(shopper, body, shownSession = "") {
    const product = body["product"] && typeof body["product"] === "object" ? body["product"] : null;
    const base2 = await this.ctx.ct.getCart(shopper.cartId);
    if (!product) {
      return base2;
    }
    const sku = typeof product["sku"] === "string" ? product["sku"] : "";
    const quantity = Number(product["quantity"] ?? 1);
    if (sku === "" || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      throw new HttpError(400, "invalid_product", "Choose a product and a quantity.");
    }
    const stored = await this.ctx.ct.getCustomObject(CONTAINERS.express, shopper.cartId);
    const existing = stored ? await this.productCart(stored.value.cartId) : null;
    if (existing) {
      if (existing.cartState === "Ordered" && shownSession !== "" && (await this.ctx.payments.cartRecord(existing.id))?.value.sessionId === shownSession) {
        return existing;
      }
      const reused = existing.cartState !== "Ordered" && isLike(existing, base2) ? await this.holding(existing, sku, quantity) : null;
      if (reused) {
        return reused;
      }
    }
    const cart = await this.ctx.ct.createCart({
      currency: base2.totalPrice.currencyCode,
      ...Object.fromEntries(CART_SETTINGS.filter((name) => base2[name] !== void 0).map((name) => [name, base2[name]])),
      ...base2.store && { store: { typeId: "store", key: base2.store.key } },
      ...base2.businessUnit && { businessUnit: { typeId: "business-unit", key: base2.businessUnit.key } },
      ...base2.customerId ? { customerId: base2.customerId } : base2.anonymousId ? { anonymousId: base2.anonymousId } : {},
      // A signed-in customer brings their own group: commercetools takes one or the other.
      ...!base2.customerId && base2.customerGroup && { customerGroup: { typeId: "customer-group", id: base2.customerGroup.id } },
      lineItems: [{ sku, quantity }],
      deleteDaysAfterLastModification: 2
    });
    await this.ctx.ct.putCustomObject(CONTAINERS.express, shopper.cartId, { cartId: cart.id }, stored?.version ?? 0).catch(() => void 0);
    return cart;
  }
  async productCart(id) {
    try {
      return await this.ctx.ct.getCart(id);
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        return null;
      }
      throw error;
    }
  }
  /** The product pages' cart with this product in it, or null when it can't take it: its last payment is still being processed, or went through. */
  async holding(cart, sku, quantity) {
    const [line, ...others] = cart.lineItems;
    if (line?.variant?.sku === sku && line.quantity === quantity && others.length === 0) {
      return cart;
    }
    let current = cart;
    if (isHeld(cart)) {
      try {
        if (await this.checkout.reopen(cart)) {
          return null;
        }
      } catch (error) {
        if (error instanceof HttpError && error.code === "payment_in_flight") {
          return null;
        }
        throw error;
      }
      current = await this.ctx.ct.getCart(cart.id);
    }
    return this.update(
      current,
      line?.variant?.sku === sku && others.length === 0 ? [{ action: "changeLineItemQuantity", lineItemId: line.id, quantity }] : [...current.lineItems.map((item) => ({ action: "removeLineItem", lineItemId: item.id })), { action: "addLineItem", sku, quantity }]
    );
  }
  async quoteFor(cart, optionId, ships) {
    let current = cart;
    let options = [];
    if (ships && current.shippingAddress?.country) {
      const methods = (await this.ctx.ct.matchingShippingMethods(current.id)).results;
      const items2 = [...current.lineItems, ...current.customLineItems].reduce((sum, item) => sum + item.totalPrice.centAmount, 0);
      options = methods.map((method) => option(method, items2)).filter((o) => o !== null);
      const chosen = options.find((o) => o.id === optionId) ?? options.find((o) => o.id === current.shippingInfo?.shippingMethod?.id) ?? options[0];
      if (chosen && chosen.id !== current.shippingInfo?.shippingMethod?.id && !isHeld(current)) {
        current = await this.update(current, [{ action: "setShippingMethod", shippingMethod: { typeId: "shipping-method", id: chosen.id } }]);
      }
      if (chosen) {
        options = [chosen, ...options.filter((o) => o.id !== chosen.id)];
      }
    }
    const total = cartTotal(current);
    const items = current.lineItems.reduce((sum, item) => sum + item.totalPrice.centAmount, 0) + current.customLineItems.filter((item) => item.totalPrice.centAmount > 0).reduce((sum, item) => sum + item.totalPrice.centAmount, 0);
    const fees = current.customLineItems.filter((item) => item.totalPrice.centAmount < 0).reduce((sum, item) => sum + item.totalPrice.centAmount, 0);
    const money = (centAmount) => ({ ...total, centAmount });
    const lines = [{ label: "Subtotal", amount: signed(money(items)), kind: "subtotal" }];
    if (current.shippingInfo) {
      lines.push({ label: current.shippingInfo.shippingMethodName, amount: decimal(current.shippingInfo.price), kind: "shipping" });
    }
    if (fees < 0 || current.discountOnTotalPrice) {
      lines.push({ label: "Discount", amount: signed(money(fees - (current.discountOnTotalPrice?.discountedAmount.centAmount ?? 0))), kind: "discount" });
    }
    if (current.taxedPrice?.totalTax && current.taxedPrice.totalTax.centAmount > 0) {
      lines.push({ label: "Tax", amount: decimal(current.taxedPrice.totalTax), kind: "tax" });
    }
    return { total: { amount: decimal(total) }, lineItems: lines, shippingOptions: options };
  }
  async update(cart, actions) {
    try {
      return await this.ctx.ct.updateCart(cart.id, cart.version, actions);
    } catch (error) {
      if (error instanceof CtError && error.isRefusal()) {
        throw new HttpError(400, "cart_refused", error.message);
      }
      throw error;
    }
  }
};
function isHeld(cart) {
  return cart.cartState === "Frozen" || cart.lock !== void 0;
}
function isLike(cart, base2) {
  return cart.totalPrice.currencyCode === base2.totalPrice.currencyCode && cart.customerId === base2.customerId && cart.store?.key === base2.store?.key && cart.businessUnit?.key === base2.businessUnit?.key && (base2.customerId !== void 0 || cart.customerGroup?.id === base2.customerGroup?.id) && CART_SETTINGS.every((name) => cart[name] === base2[name]);
}
function isWithin(address2, shared) {
  return address2?.country === shared.country && (shared.state === void 0 || shared.state === (address2?.state ?? address2?.region)) && (shared.city === void 0 || shared.city === address2?.city) && (shared.postalCode === void 0 || (address2?.postalCode ?? "").startsWith(shared.postalCode));
}
function isFilledWith(cart, wanted) {
  const same = (address2, other) => Object.entries(other).every(([name, value]) => address2?.[name] === value);
  return cart.customerEmail === wanted.email && same(cart.billingAddress, wanted.billing) && (wanted.shipping === null || same(cart.shippingAddress, wanted.shipping)) && (!wanted.option || wanted.option === cart.shippingInfo?.shippingMethod?.id);
}
function option(method, items) {
  const rate = method.zoneRates.flatMap((zone) => zone.shippingRates).find((r) => r.isMatching !== false);
  if (!rate) {
    return null;
  }
  const free = rate.freeAbove !== void 0 && items >= rate.freeAbove.centAmount;
  const price = free ? { ...rate.price, centAmount: 0 } : rate.tiers?.find((tier) => tier.isMatching === true)?.price ?? rate.price;
  const label = method.localizedName?.["en"] ?? method.name;
  const detail = method.localizedDescription?.["en"];
  return { id: method.id, label, amount: decimal(price), ...detail && { detail } };
}
function signed(money) {
  return money.centAmount < 0 ? `-${decimal({ ...money, centAmount: -money.centAmount })}` : decimal(money);
}
function addressOf(value) {
  if (!value || typeof value !== "object") {
    return null;
  }
  const source = value;
  const address2 = {};
  for (const key of ["name", "line1", "line2", "city", "state", "postalCode", "country"]) {
    const raw = source[key];
    if (typeof raw === "string" && raw.trim() !== "") {
      address2[key] = raw.trim();
    }
  }
  if (address2.state) {
    address2.state = address2.state.replace(/[\u2018\u2019]/g, "'");
  }
  if (address2.country !== void 0) {
    const country2 = address2.country.toUpperCase();
    if (/^[A-Z]{2}$/.test(country2)) {
      address2.country = country2;
    } else {
      delete address2.country;
    }
  }
  return address2;
}
function ctAddress(address2, payer) {
  const [first, ...rest] = (address2.name ?? payer.name ?? "").trim().split(/\s+/);
  return {
    country: address2.country ?? "",
    ...first && { firstName: first },
    ...rest.length > 0 && { lastName: rest.join(" ") },
    ...address2.line1 && { streetName: address2.line1 },
    ...address2.line2 && { additionalStreetInfo: address2.line2 },
    ...address2.city && { city: address2.city },
    ...address2.state && { state: address2.state },
    ...address2.postalCode && { postalCode: address2.postalCode },
    ...payer.email && { email: payer.email },
    ...payer.phone && { phone: payer.phone }
  };
}

// src/connector/modifications.ts
var Modifications = class {
  constructor(ctx, review) {
    this.ctx = ctx;
    this.review = review;
  }
  async capture(paymentId, amount, transactionId) {
    return this.locked(paymentId, transactionId, (payment) => this.captureUnlocked(payment, amount, transactionId));
  }
  /** after_order mode: captures a hold right after its order, inside the lock. */
  async captureDue(payment) {
    return this.checked(payment.id, "after the order", await this.captureUnlocked(payment, null));
  }
  /** Captures the hold when the order is fulfilled. */
  async captureFulfilled(paymentId) {
    return this.checked(paymentId, "on fulfilment", await this.capture(paymentId, null));
  }
  /** The job's try at an after_order capture Pay.com didn't answer. */
  async retryCapture(paymentId) {
    return this.locked(
      paymentId,
      void 0,
      async (payment) => this.ctx.payments.state(payment) === "authorized" && this.ctx.payments.field(payment, F.captureDue) === true ? this.captureDue(payment) : "received"
    );
  }
  /** A capture nobody asked for by hand that wasn't done, or maybe was: the payment is held for the merchant to decide. */
  async checked(paymentId, when, outcome) {
    if (outcome === "rejected" || outcome === "unknown") {
      const { gateway, payments } = this.ctx;
      const fresh = await payments.get(paymentId);
      const reason = outcome === "unknown" ? `The capture ${when}: ${OUTCOME_UNKNOWN}` : `The capture ${when} failed. Capture it again, or cancel the order.`;
      await gateway.markNeedsReview(await gateway.snapshotOf(fresh), reason, payments.text(fresh, F.paymentId) || null);
    }
    return outcome;
  }
  async captureUnlocked(payment, amount, transactionId) {
    const { payments } = this.ctx;
    const holdId = payments.text(payment, F.paymentId);
    if (!["authorized", "review"].includes(payments.state(payment)) || !holdId.startsWith("hld_") || payments.text(payment, F.captureChargeId) !== "") {
      return this.refuse(payment, transactionId, "There is no authorization to capture.");
    }
    const planned = payAmount(payment.amountPlanned);
    const minor = amount ? payAmount(withDigits(amount, payment)) : null;
    if (minor !== null && (minor <= 0 || minor > planned)) {
      return this.refuse(payment, transactionId, "The capture is more than what was authorized.");
    }
    let charge;
    try {
      charge = await this.actions(payment).capture(holdId, minor, `capture-${transactionId ?? `${holdId}-${minor ?? "full"}`}`);
    } catch (error) {
      return this.failed(payment, transactionId, "The capture failed", error);
    }
    const chargeId = String(charge["id"] ?? "");
    const taken = typeof charge["amount"] === "number" ? charge["amount"] : minor ?? planned;
    const captured = ctMoney(taken, payment.amountPlanned.currencyCode, payment.amountPlanned.fractionDigits);
    const updated = await payments.update(payment, (current) => [
      ...transactionId ? [{ action: "changeTransactionState", transactionId, state: "Success" }, { action: "changeTransactionInteractionId", transactionId, interactionId: chargeId }] : payments.transaction(current, "Charge", "Success", chargeId, captured),
      ...payments.fields({ [F.state]: "paid", [F.captureChargeId]: chargeId, [F.captureDue]: void 0, [F.reviewReason]: void 0, [F.reviewPaymentId]: void 0 }),
      ...payments.status("paid", taken < planned ? "Captured in part." : "Captured."),
      payments.note(`Captured ${taken < planned ? "part of " : ""}Pay.com hold ${holdId} as charge ${chargeId}.`)
    ]);
    const orderId = payments.text(updated, F.orderId);
    if (orderId !== "") {
      await this.ctx.gateway.setOrderPaymentState(orderId, taken < planned ? "BalanceDue" : "Paid");
    }
    return "approved";
  }
  async refund(paymentId, amount, transactionId) {
    return this.locked(paymentId, transactionId, async (payment) => {
      const { payments } = this.ctx;
      const chargeId = [F.captureChargeId, F.paymentId, F.chargeId, F.reviewPaymentId].map((name) => payments.text(payment, name)).find((id) => id.startsWith("chrg_")) ?? "";
      if (chargeId === "" || !["paid", "refunded", "review"].includes(payments.state(payment))) {
        return this.refuse(payment, transactionId, "There is no captured payment to refund.");
      }
      const actions = this.actions(payment);
      let refund;
      let charged;
      try {
        const charge = await this.ctx.pay(payments.account(payment)).getCharge(chargeId);
        charged = Number(charge["amount"] ?? payAmount(payment.amountPlanned));
        const recorded = payments.refunded(payment);
        const already = Math.max(recorded, Number(charge["amount_refunded"] ?? 0));
        const minor = amount ? payAmount(withDigits(amount, payment)) : charged - already;
        const failed = payments.list(payment, F.failedRefunds).length;
        const key = `refund-${transactionId ?? `${chargeId}-${amount ? minor : "rest"}-${recorded}${failed > 0 ? `-${failed}` : ""}`}`;
        refund = await actions.findRefund(chargeId, key);
        if (refund === null) {
          if (minor <= 0 || already + minor > charged) {
            return await this.refuse(payment, transactionId, "The refund is more than what is left to refund.");
          }
          refund = await actions.refund(chargeId, minor, `refund-${payments.text(payment, F.reference)}`, key, { order_id: payment.id });
        }
      } catch (error) {
        return this.failed(payment, transactionId, "The refund failed", error);
      }
      await this.ctx.gateway.recordRefund(payment, refund, chargeId, charged, `Refunded through Pay.com charge ${chargeId} (${String(refund["id"] ?? "")}).`, transactionId);
      return PaymentActions.isPending(refund) ? "received" : "approved";
    });
  }
  /**
   * Cancel an authorization, or stop a checkout that hasn't paid yet. A payment under review goes
   * back to the customer, whatever it is, as when the review is denied.
   */
  async cancel(paymentId, transactionId) {
    return this.locked(paymentId, transactionId, async (payment) => {
      const { payments } = this.ctx;
      const holdId = this.openHold(payment);
      if (payments.state(payment) === "review" && (holdId !== "" || transactionId === void 0)) {
        try {
          await this.review.giveBack(payment, "Cancelled while under review", transactionId);
        } catch (error) {
          if (transactionId !== void 0 && error instanceof HttpError && error.status === 409) {
            return this.refuse(payment, transactionId, error.message);
          }
          throw error;
        }
        return "approved";
      }
      if (holdId !== "") {
        try {
          await this.actions(payment).cancel(holdId, `cancel-${transactionId ?? holdId}`);
        } catch (error) {
          return this.failed(payment, transactionId, "The authorization could not be cancelled", error);
        }
        await payments.update(payment, (current) => [
          ...transactionId ? [{ action: "changeTransactionState", transactionId, state: "Success" }] : payments.transaction(current, "CancelAuthorization", "Success", holdId),
          ...payments.fields({ [F.state]: "cancelled", [F.paymentId]: holdId, [F.captureDue]: void 0, [F.reviewReason]: void 0, [F.reviewPaymentId]: void 0 }),
          ...payments.status("cancelled", "Authorization cancelled."),
          payments.note(`Cancelled Pay.com hold ${holdId}.`)
        ]);
        return "approved";
      }
      if (payments.state(payment) === "pending" && payment.interfaceId) {
        let release;
        try {
          release = await this.ctx.pay(payments.account(payment)).releasePaymentSession(payment.interfaceId);
        } catch (error) {
          return this.failed(payment, transactionId, "The checkout could not be cancelled", error);
        }
        if (release === SessionRelease.IN_PROGRESS) {
          const marked = await payments.markInProgress(payment);
          if (transactionId === void 0) {
            throw new HttpError(409, "payment_in_flight", "A payment on this checkout is being processed, so it can't be cancelled now.");
          }
          return this.refuse(marked, transactionId, "A payment on this checkout is being processed, so it can't be cancelled now.");
        }
        if (release === SessionRelease.COMPLETED) {
          return this.refuse(payment, transactionId, "The payment already went through; refund it instead.");
        }
        const updated = await payments.update(payment, () => [
          ...transactionId ? [{ action: "changeTransactionState", transactionId, state: "Success" }] : [],
          ...payments.fields({ [F.state]: "cancelled", [F.released]: true }),
          payments.note("Checkout cancelled; its Pay.com session is blocked.")
        ]);
        await this.ctx.gateway.releaseCart(updated);
        return "approved";
      }
      return this.refuse(payment, transactionId, "There is nothing to cancel.");
    });
  }
  /** commercetools Checkout's automatic reversal: refund a capture, or cancel an authorization. */
  async reverse(paymentId) {
    const payment = await this.ctx.payments.get(paymentId);
    const state = this.ctx.payments.state(payment);
    if (state === "paid") {
      return this.refund(paymentId, null);
    }
    if (state === "authorized" || state === "pending" || state === "review") {
      return this.cancel(paymentId);
    }
    throw new HttpError(400, "nothing_to_reverse", "There is no successful payment transaction to reverse.");
  }
  /** The hold of an authorized payment, or of one held for review, that wasn't captured. '' without one. */
  openHold(payment) {
    const { payments } = this.ctx;
    if (!["authorized", "review"].includes(payments.state(payment)) || payments.text(payment, F.captureChargeId) !== "") {
      return "";
    }
    return [F.paymentId, F.reviewPaymentId].map((name) => payments.text(payment, name)).find((id) => id.startsWith("hld_")) ?? "";
  }
  actions(payment) {
    return new PaymentActions(this.ctx.pay(this.ctx.payments.account(payment)), this.ctx.now);
  }
  async locked(paymentId, transactionId, fn) {
    const found = await this.ctx.payments.byId(paymentId);
    if (!found) {
      throw new HttpError(404, "payment_not_found", "No Pay.com payment with that id.");
    }
    return this.ctx.lock.synchronized(lockKey(paymentId), 1e4, async () => {
      const payment = await this.ctx.payments.get(paymentId);
      if (transactionId !== void 0 && payment.transactions.find((t) => t.id === transactionId)?.state !== "Initial") {
        return "received";
      }
      return fn(payment);
    });
  }
  /**
   * Pay.com's error: a refusal is recorded; no answer is not, and the caller is told to try again.
   * One that leaves open whether it was done is neither: the transaction waits.
   */
  async failed(payment, transactionId, what, error) {
    if (isNoAnswer(error)) {
      this.ctx.logger.warning("Pay.com did not answer", { payment_id: payment.id, action: what, error });
      throw new HttpError(503, "try_again", "Pay.com didn't answer; try again.");
    }
    if (error instanceof UnknownOutcomeError) {
      const { payments } = this.ctx;
      this.ctx.logger.error("Pay.com could not confirm", { payment_id: payment.id, action: what, error });
      await payments.update(payment, () => [
        ...transactionId ? [{ action: "changeTransactionState", transactionId, state: "Pending" }] : [],
        ...payments.status("unknown", OUTCOME_UNKNOWN),
        payments.note(`${what}: ${OUTCOME_UNKNOWN}`)
      ]);
      return "unknown";
    }
    if (!(error instanceof ApiError)) {
      throw error;
    }
    return this.refuse(payment, transactionId, `${what}: ${redactText(error.message)}`);
  }
  async refuse(payment, transactionId, reason) {
    const { payments } = this.ctx;
    await payments.update(payment, () => [...transactionId ? [{ action: "changeTransactionState", transactionId, state: "Failure" }] : [], payments.note(reason)]);
    return "rejected";
  }
};
function withDigits(amount, payment) {
  return { ...amount, fractionDigits: typeof amount.fractionDigits === "number" ? amount.fractionDigits : payment.amountPlanned.fractionDigits };
}

// src/connector/reconciler.ts
var DAY = 24 * 60 * 6e4;
var OPEN_DAYS = 2;
var AUTHORIZATION_DAYS = 8;
var IN_PROGRESS_DAYS = 14;
var PAGE = 100;
var RUN_MS = 4 * 6e4;
var UNSENT_MS = 10 * 6e4;
var Reconciler = class {
  constructor(ctx, webhooks, modifications, renewals) {
    this.ctx = ctx;
    this.webhooks = webhooks;
    this.modifications = modifications;
    this.renewals = renewals;
  }
  async run() {
    const webhooks = await this.webhooks.processDue();
    const settled = await this.settleAll();
    await this.webhooks.forgetOld();
    await this.forgetExpired();
    return { webhooks, settled };
  }
  async settleAll() {
    const { ctx } = this;
    const started = ctx.now();
    const where = watched(started);
    const stored = await ctx.ct.getCustomObject(CONTAINERS.job, "reconciler");
    const first = stored?.value.after ?? "";
    let after = first;
    let wrapped = first === "";
    let settled = 0;
    for (; ; ) {
      const page = await ctx.payments.page(where, after, PAGE);
      for (const payment of page) {
        if (wrapped && first !== "" && payment.id > first) {
          await this.leaveOff(first, "");
          return settled;
        }
        settled += await this.settle(payment) ? 1 : 0;
        after = payment.id;
        if (ctx.now() - started > RUN_MS) {
          await this.leaveOff(first, after);
          return settled;
        }
      }
      if (page.length < PAGE) {
        if (wrapped) {
          await this.leaveOff(first, "");
          return settled;
        }
        wrapped = true;
        after = "";
      }
    }
  }
  /** Where the next run starts. '' is the beginning. */
  async leaveOff(before, after) {
    if (before !== after) {
      await this.ctx.ct.putCustomObject(CONTAINERS.job, "reconciler", { after });
    }
  }
  async settle(payment) {
    const { ctx } = this;
    if (!ctx.hasKey(ctx.payments.account(payment))) {
      return false;
    }
    return this.guard(payment, async () => {
      const state = ctx.payments.state(payment);
      if (state === "failed" || state === "cancelled") {
        return this.settleClosed(payment);
      }
      if (!payment.interfaceId && ctx.payments.text(payment, F.source) === "recurring") {
        return this.recoverRenewal(payment);
      }
      const result2 = await finalizePayment(ctx, payment, "reconciler");
      if (result2.outcome === Outcome.PENDING && state === "pending" && Date.parse(payment.createdAt) < ctx.now() - ctx.config.pendingTimeoutMs) {
        await this.releaseAbandoned(payment);
      }
      if (state === "authorized" && ctx.payments.field(payment, F.captureDue) === true) {
        await this.modifications.retryCapture(payment.id);
      }
      return result2.outcome !== Outcome.PENDING;
    });
  }
  /**
   * A checkout locked but never paid: block its session first, and only a session nothing can pay
   * any more lets the cart go. A bank payment waiting for its funds keeps it, and so does an error:
   * the next run asks again.
   */
  async releaseAbandoned(payment) {
    const { ctx } = this;
    const release = payment.interfaceId ? await ctx.pay(ctx.payments.account(payment)).releasePaymentSession(payment.interfaceId) : SessionRelease.RELEASED;
    if (release === SessionRelease.IN_PROGRESS) {
      await ctx.payments.markInProgress(payment);
      return;
    }
    if (release === SessionRelease.COMPLETED) {
      await finalizePayment(ctx, await ctx.payments.get(payment.id), "unpaid_cancel");
      return;
    }
    const updated = await ctx.payments.update(
      await ctx.payments.get(payment.id),
      (current) => ctx.payments.state(current) === "pending" ? [...ctx.payments.fields({ [F.state]: "cancelled", [F.released]: true }), ctx.payments.note("Not paid in time: the session is blocked and the cart released.")] : []
    );
    await ctx.gateway.releaseCart(updated);
  }
  /** A cancelled or failed Payment whose session paid after all is reopened or given back. */
  async settleClosed(payment) {
    const { ctx } = this;
    const closed = async (current) => void await ctx.payments.update(current, () => ctx.payments.fields({ [F.closedSettled]: true }));
    if (!payment.interfaceId || ctx.payments.text(payment, F.paymentId) !== "") {
      await closed(payment);
      return false;
    }
    const result2 = await finalizePayment(ctx, payment, "reconciler");
    if (result2.outcome === Outcome.PENDING) {
      const release = await ctx.pay(ctx.payments.account(payment)).releasePaymentSession(payment.interfaceId);
      if (release === SessionRelease.IN_PROGRESS) {
        await ctx.payments.markInProgress(payment);
      } else if (release === SessionRelease.RELEASED) {
        await closed(payment);
      }
      return false;
    }
    const fresh = await ctx.payments.get(payment.id);
    if (["failed", "cancelled"].includes(ctx.payments.state(fresh))) {
      await closed(fresh);
    }
    return true;
  }
  async recoverRenewal(payment) {
    const { ctx } = this;
    if (ctx.payments.text(payment, F.chargeId) !== "") {
      return (await finalizePayment(ctx, payment, "reconciler")).outcome !== Outcome.PENDING;
    }
    const sentAt = ctx.payments.field(payment, F.chargeSentAt);
    if (typeof sentAt !== "number") {
      if (Date.parse(payment.createdAt) < ctx.now() - UNSENT_MS) {
        await ctx.payments.update(
          payment,
          (current) => ctx.payments.state(current) === "pending" && ctx.payments.field(current, F.chargeSentAt) === void 0 ? [...ctx.payments.fields({ [F.state]: "failed", [F.closedSettled]: true }), ctx.payments.note("Never sent to Pay.com: nothing was charged.")] : []
        );
      }
      return false;
    }
    const token2 = payment.paymentMethodInfo.token?.value ?? "";
    if (!token2.startsWith("pm_")) {
      return false;
    }
    const result2 = await this.renewals(ctx.payments.account(payment)).recover(
      await ctx.gateway.snapshotOf(payment),
      token2,
      ctx.payments.text(payment, F.customerReference),
      1,
      `Order ${ctx.payments.text(payment, F.orderNumber)}`,
      { cart_id: ctx.payments.text(payment, F.cartId) },
      Math.floor((ctx.now() - sentAt) / 1e3)
    );
    return result2.outcome !== Outcome.PENDING;
  }
  async guard(payment, run) {
    try {
      return await run();
    } catch (error) {
      this.ctx.logger.warning("Pay.com reconcile failed", { payment_id: payment.id, error: error instanceof Error ? error : String(error) });
      return false;
    }
  }
  /** Locks whose holder crashed, old rate-limit windows, connect attempts and unfinished cards. */
  async forgetExpired() {
    const { ctx } = this;
    for (const container of [CONTAINERS.locks, CONTAINERS.rate, CONTAINERS.connect, CONTAINERS.setups]) {
      const expired = await ctx.ct.queryCustomObjects(container, [`value(expiresAt < ${ctx.now()})`], { limit: 100 });
      for (const item of expired.results) {
        await ctx.ct.deleteCustomObject(container, item.key, item.version).catch(() => void 0);
      }
    }
  }
};
function watched(now) {
  const states = (...names) => `custom(fields(${F.state} in (${names.map(lit).join(", ")})))`;
  const since = (days) => `createdAt > ${lit(new Date(now - days * DAY).toISOString())}`;
  const open = `not(custom(fields(${F.closedSettled} = true)))`;
  return [
    `(${states("pending")} and ${since(OPEN_DAYS)})`,
    `(${states("processing")} and ${since(IN_PROGRESS_DAYS)})`,
    `(${states("authorized")} and ${since(AUTHORIZATION_DAYS)})`,
    `(${states("failed", "cancelled")} and ${since(OPEN_DAYS)} and ${open})`,
    `(${states("pending", "failed", "cancelled")} and custom(fields(${F.inProgressSince} > ${now - IN_PROGRESS_DAYS * DAY})) and ${open})`
  ].join(" or ");
}

// src/connector/recurring.ts
import { randomBytes as randomBytes4 } from "node:crypto";
var Recurring = class {
  constructor(ctx, charger) {
    this.ctx = ctx;
    this.charger = charger;
  }
  async transaction(draft) {
    try {
      return await this.ctx.lock.synchronized(`pay-com-recurring-${draft.cartId}`, 1e4, () => this.charge(draft));
    } catch (error) {
      if (error instanceof LockNotAcquired) {
        throw new HttpError(409, "transaction_in_progress", "This cart is being charged right now. Ask again in a moment.");
      }
      throw error;
    }
  }
  async charge(draft) {
    const { ctx } = this;
    if (draft.type !== "Recurring") {
      throw new HttpError(400, "invalid_type", "Only Recurring transactions are supported.");
    }
    if (!draft.paymentMethodId) {
      throw new HttpError(400, "payment_method_required", "paymentMethodId is required.");
    }
    const cart = await ctx.ct.getCart(draft.cartId);
    if (!cart.customerId) {
      throw new HttpError(400, "customer_required", "The cart has no customer.");
    }
    let method;
    try {
      method = await ctx.ct.getPaymentMethod(draft.paymentMethodId);
    } catch (error) {
      if (error instanceof CtError && error.isNotFound()) {
        throw new HttpError(404, "payment_method_not_found", "No such stored payment method.");
      }
      throw error;
    }
    const token2 = method.token?.value ?? "";
    if (method.customer?.id !== cart.customerId || method.paymentInterface !== PAYMENT_INTERFACE || method.interfaceAccount !== accountOf(ctx.config) || !token2.startsWith("pm_")) {
      throw new HttpError(400, "payment_method_mismatch", "The stored payment method is not this customer's Pay.com card in this environment.");
    }
    const total = cartTotal(cart);
    const amount = draft.amount ?? total;
    if (amount.currencyCode !== total.currencyCode || amount.centAmount > total.centAmount || amount.centAmount <= 0) {
      throw new HttpError(400, "invalid_amount", "The amount must be in the cart's currency and at most its total.");
    }
    const repeated = await this.repeated(draft, amount, total);
    if (repeated) {
      return this.answer(repeated);
    }
    const orderNumber = draft.futureOrderNumber && /^[A-Za-z0-9_.-]{1,64}$/.test(draft.futureOrderNumber) ? draft.futureOrderNumber : `${ctx.config.orderNumberPrefix}${ctx.now().toString(36).toUpperCase()}${randomBytes4(3).toString("hex").toUpperCase()}`;
    const customerReference = await ctx.cards.customerReference(cart.customerId);
    const payment = await ctx.ct.createPayment({
      amountPlanned: { centAmount: amount.centAmount, currencyCode: amount.currencyCode, fractionDigits: total.fractionDigits },
      paymentMethodInfo: { paymentInterface: PAYMENT_INTERFACE, method: method.method ?? "card", token: { value: token2 } },
      customer: { typeId: "customer", id: cart.customerId },
      ...draft.checkoutTransactionItemId && { checkoutTransactionItemId: draft.checkoutTransactionItemId },
      custom: {
        type: { typeId: "type", key: PAYMENT_TYPE_KEY },
        fields: {
          [F.state]: "pending",
          [F.reference]: `${ctx.config.referencePrefix}${orderNumber}`,
          [F.orderNumber]: orderNumber,
          [F.cartId]: cart.id,
          [F.customerReference]: customerReference,
          [F.account]: accountOf(ctx.config),
          [F.source]: "recurring",
          [F.storedMethodId]: method.id
        }
      }
    });
    try {
      await ctx.ct.updateCart(cart.id, cart.version, [{ action: "addPayment", payment: { typeId: "payment", id: payment.id } }]);
    } catch (error) {
      await ctx.payments.update(payment, () => [...ctx.payments.fields({ [F.state]: "failed", [F.closedSettled]: true }), ctx.payments.note("The payment could not be added to its cart: nothing was charged.")]).catch(() => void 0);
      throw error;
    }
    const sent = await ctx.payments.update(payment, () => ctx.payments.fields({ [F.chargeSentAt]: ctx.now() }));
    await this.charger().charge(await ctx.gateway.snapshotOf(sent), token2, customerReference, 1, `Order ${orderNumber}`, { cart_id: cart.id });
    return this.answer(await ctx.payments.get(payment.id));
  }
  /**
   * The Payment an earlier request made for the same thing: the same Checkout transaction item, or
   * one that already takes what the cart costs. A payment that failed is no reason not to try again,
   * unless this is the very same request, and it got as far as Pay.com.
   */
  async repeated(draft, amount, total) {
    const { payments } = this.ctx;
    const earlier = await payments.recurringOf(draft.cartId);
    const same = draft.checkoutTransactionItemId ? earlier.find((payment) => payment.checkoutTransactionItemId === draft.checkoutTransactionItemId && !(payments.state(payment) === "failed" && payments.field(payment, F.chargeSentAt) === void 0)) : void 0;
    if (same) {
      return same;
    }
    const live = earlier.filter((payment) => !["failed", "cancelled"].includes(payments.state(payment)));
    const taken = live.reduce((sum, payment) => sum + payAmount(payment.amountPlanned), 0);
    return taken + payAmount({ ...total, centAmount: amount.centAmount }) > payAmount(total) ? live[0] ?? null : null;
  }
  /** A payment held for review may have the customer's money: it is no reason to charge the cycle again. */
  answer(payment) {
    const state = this.ctx.payments.state(payment);
    if (state === "failed" || state === "cancelled") {
      return { transactionStatus: { state: "Failed", errors: [{ code: "PaymentRejected", message: `Payment '${payment.id}' has been rejected.` }] }, paymentId: payment.id };
    }
    const waits = state === "pending" || state === "processing" || state === "review";
    return { transactionStatus: { state: waits ? "Pending" : "Completed", errors: [] }, paymentId: payment.id };
  }
};

// src/connector/review.ts
var HELD_DAYS = 90;
var Review = class {
  constructor(ctx) {
    this.ctx = ctx;
  }
  /** Payments held for review in the last 90 days, newest first. */
  async held() {
    const { ctx } = this;
    const found = await ctx.payments.inState(["review"], ctx.now() - HELD_DAYS * 24 * 60 * 6e4, 100);
    return found.reverse().map((payment) => ({
      id: payment.id,
      amount: { centAmount: payment.amountPlanned.centAmount, currencyCode: payment.amountPlanned.currencyCode, fractionDigits: payment.amountPlanned.fractionDigits },
      orderNumber: ctx.payments.text(payment, F.orderNumber),
      orderId: ctx.payments.text(payment, F.orderId) || null,
      reason: ctx.payments.text(payment, F.reviewReason),
      method: payment.paymentMethodInfo.name?.["en"] ?? payment.paymentMethodInfo.method ?? "",
      createdAt: payment.createdAt
    }));
  }
  async decide(paymentId, decision, by) {
    const { ctx } = this;
    if (!await ctx.payments.byId(paymentId)) {
      throw new HttpError(404, "payment_not_found", "No Pay.com payment with that id.");
    }
    return ctx.lock.synchronized(lockKey(paymentId), 1e4, async () => {
      const payment = await ctx.payments.get(paymentId);
      if (ctx.payments.state(payment) !== "review") {
        throw new HttpError(409, "not_in_review", "This payment is not waiting for a review.");
      }
      if (decision === "accept") {
        return { state: await this.accept(payment, by) };
      }
      const updated = await this.giveBack(payment, `Review denied (${by})`);
      const state = ctx.payments.state(updated);
      const orderId = ctx.payments.text(updated, F.orderId);
      if (orderId !== "" && state === "cancelled") {
        const order = await ctx.ct.getOrder(orderId);
        if (order.orderState !== "Cancelled") {
          await ctx.ct.updateOrder(order.id, order.version, [{ action: "changeOrderState", orderState: "Cancelled" }, { action: "changePaymentState", paymentState: "Failed" }]);
        }
      }
      return { state };
    });
  }
  /**
   * The payment becomes the Payment's own, also when the bank approved a part of it only. A dispute
   * it has now was decided on too: its review id stays, so the Finalizer doesn't raise it again.
   */
  async accept(payment, by) {
    const { ctx } = this;
    const held = await this.heldBy(payment);
    if (held.paymentId === "") {
      throw new HttpError(409, "no_payment", "Pay.com has not confirmed a payment here, so there is nothing to accept yet. Look for it in the Pay.com dashboard.");
    }
    if (held.second) {
      return ctx.payments.state(await this.keepOwn(payment, held.paymentId, `Review accepted (${by}): the order keeps its first payment.`));
    }
    const state = held.authorized ? "authorized" : "paid";
    let orderId;
    try {
      orderId = await ctx.gateway.ensureOrder(payment, held.authorized ? "Pending" : "Paid");
    } catch (error) {
      if (error instanceof OrderRejected) {
        throw new HttpError(409, "order_refused", `The order can't be created: ${error.message} Deny the payment instead.`);
      }
      throw error;
    }
    await ctx.payments.update(payment, (current) => [
      ...held.holdId !== "" ? ctx.payments.transaction(current, "Authorization", "Success", held.holdId) : [],
      ...held.charge ? ctx.payments.transaction(current, "Charge", "Success", held.chargeId, held.taken) : [],
      ...ctx.payments.fields({
        [F.state]: state,
        [F.paymentId]: held.paymentId,
        ...held.holdId !== "" && held.charge && { [F.captureChargeId]: held.chargeId },
        [F.voided]: ctx.payments.list(current, F.voided).filter((id) => id !== held.paymentId),
        [F.reviewReason]: void 0,
        [F.reviewPaymentId]: held.charge?.["disputed"] ? held.paymentId : void 0,
        ...orderId !== null && { [F.orderId]: orderId }
      }),
      ...ctx.payments.status(state, "Review accepted."),
      ctx.payments.note(`Review accepted (${by}).`)
    ]);
    return state;
  }
  /**
   * Gives a payment under review back: when it is denied, and when its order or the payment is
   * cancelled meanwhile. Inside the Payment's lock. When Pay.com refuses, or can't say, the payment
   * stays under review.
   */
  async giveBack(payment, why, transactionId) {
    const { ctx } = this;
    const held = await this.heldBy(payment);
    const actions = new PaymentActions(ctx.pay(ctx.payments.account(payment)), ctx.now);
    let pending = false;
    try {
      if (held.authorized) {
        await actions.cancel(held.holdId, `deny-${held.holdId}`);
      } else if (held.charge && Number(held.charge["amount_refunded"] ?? 0) < Number(held.charge["amount"] ?? 0)) {
        const failed = ctx.payments.list(payment, F.failedRefunds).length;
        const refund = await actions.refund(held.chargeId, null, `void-${ctx.payments.text(payment, F.reference)}`, `deny-${held.chargeId}${failed > 0 ? `-${failed}` : ""}`, { order_id: payment.id, reason: "review_denied" });
        pending = PaymentActions.isPending(refund);
      }
    } catch (error) {
      if (isNoAnswer(error)) {
        throw new HttpError(503, "try_again", "Pay.com didn't answer; try again.");
      }
      if (error instanceof UnknownOutcomeError) {
        await ctx.payments.update(payment, () => ctx.payments.fields({ [F.reviewReason]: OUTCOME_UNKNOWN }).concat(ctx.payments.note(`${why}: ${OUTCOME_UNKNOWN}`)));
        throw new HttpError(409, "outcome_unknown", OUTCOME_UNKNOWN);
      }
      if (error instanceof ApiError) {
        throw new HttpError(409, "refund_refused", `Pay.com refused to give the payment back: ${redactText(error.message)}`);
      }
      throw error;
    }
    const given = pending ? "the refund is pending at the bank" : "the payment was given back";
    if (held.second) {
      return this.keepOwn(payment, held.paymentId, `${why}; ${given}. The order keeps its first payment.`);
    }
    const updated = await ctx.payments.update(payment, (current) => {
      const earlier = current.transactions.some((t) => t.interactionId === held.paymentId && t.state === "Failure");
      const id = `${held.paymentId || current.id}${earlier ? `-${current.transactions.length}` : ""}`;
      return [
        ...transactionId ? [{ action: "changeTransactionState", transactionId, state: "Success" }] : ctx.payments.transaction(current, held.authorized ? "CancelAuthorization" : "Refund", pending ? "Pending" : "Success", id, held.charge || held.holdId !== "" ? held.taken : void 0),
        ...ctx.payments.fields({ [F.state]: "cancelled", [F.voided]: [...new Set([...ctx.payments.list(current, F.voided), held.paymentId, id].filter(Boolean))], [F.reviewReason]: void 0, [F.reviewPaymentId]: void 0 }),
        ...ctx.payments.status("cancelled", `${why}; ${given}.`),
        ctx.payments.note(`${why}; ${given}.`)
      ];
    });
    if (ctx.payments.text(updated, F.orderId) === "") {
      await ctx.gateway.releaseCart(updated);
    }
    return updated;
  }
  /** A second payment was under review, and is dealt with: the Payment goes on with the one it had. */
  async keepOwn(payment, second, note) {
    const { gateway, payments } = this.ctx;
    const state = payments.text(payment, F.paymentId).startsWith("hld_") && payments.text(payment, F.captureChargeId) === "" ? "authorized" : "paid";
    const updated = await payments.update(payment, (current) => [
      ...payments.fields({ [F.state]: state, [F.voided]: [.../* @__PURE__ */ new Set([...payments.list(current, F.voided), second])], [F.reviewReason]: void 0, [F.reviewPaymentId]: void 0 }),
      ...payments.status(state, note),
      payments.note(note)
    ]);
    const orderId = payments.text(updated, F.orderId);
    if (orderId !== "" && state === "paid") {
      await gateway.setOrderPaymentState(orderId, "Paid");
    }
    return updated;
  }
  /** What Pay.com holds of a payment under review, read now. */
  async heldBy(payment) {
    const { ctx } = this;
    const pay = ctx.pay(ctx.payments.account(payment));
    const session = payment.interfaceId ? await pay.getPaymentSession(payment.interfaceId) : null;
    const own = session?.holdId ? await pay.getHold(session.holdId) : null;
    const review = ctx.payments.text(payment, F.reviewPaymentId);
    const other = review !== "" && ![session?.holdId, session?.chargeId, captureOf2(own)].includes(review) ? review : "";
    const holdId = other !== "" ? other.startsWith("hld_") ? other : "" : session?.holdId ?? "";
    const hold = other === "" ? own : holdId !== "" ? await pay.getHold(holdId) : null;
    const authorized = hold !== null && hold["status"] === "requires_capture" && !hold["canceled"];
    const chargeId = captureOf2(hold) || (other !== "" ? holdId !== "" ? "" : other : session?.chargeId ?? ctx.payments.text(payment, F.chargeId));
    const charge = !authorized && chargeId !== "" ? await pay.getCharge(chargeId) : null;
    const amount = Number(charge?.["amount"] ?? hold?.["amount"] ?? session?.amount ?? 0);
    return {
      authorized,
      holdId,
      chargeId,
      charge,
      paymentId: holdId !== "" ? holdId : chargeId,
      second: other !== "" && !["", other].includes(ctx.payments.text(payment, F.paymentId)) && ctx.payments.text(payment, F.captureChargeId) !== other,
      taken: ctMoney(amount, payment.amountPlanned.currencyCode, payment.amountPlanned.fractionDigits)
    };
  }
};
function captureOf2(hold) {
  const charges = hold && isJson(hold["charges"]) && Array.isArray(hold["charges"]["data"]) ? hold["charges"]["data"] : [];
  return String(charges.find(isJson)?.["id"] ?? "");
}

// src/connector/settings.ts
var SETTING_KEYS = ["captureMode", "paymentForm", "savedCards", "expressCart", "expressProduct", "expressCheckout", "expressRequiredFields", "expressFillableFields"];
var LISTS = ["expressRequiredFields", "expressFillableFields"];
var CHOICES = {
  captureMode: ["automatic", "after_order", "manual"],
  paymentForm: ["dropin", "fields"]
};
var KEY = "settings";
var REFRESH_MS2 = 3e4;
var SettingsStore = class {
  constructor(ct, config, now = () => Date.now()) {
    this.ct = ct;
    this.config = config;
    this.now = now;
    this.defaults = pick(config);
  }
  defaults;
  loadedAt = Number.NEGATIVE_INFINITY;
  stored = null;
  /** Read the merchant's settings again when they're older than 30 seconds, and apply them. */
  async refresh(force = false) {
    if (!force && this.now() - this.loadedAt < REFRESH_MS2) {
      return;
    }
    const found = await this.ct.getCustomObject(CONTAINERS.settings, KEY);
    this.stored = found?.value ?? null;
    this.loadedAt = this.now();
    Object.assign(this.config, this.defaults, valid2(this.stored?.values ?? {}));
  }
  view() {
    return {
      settings: pick(this.config),
      deployment: this.defaults,
      setInMerchantCenter: Object.keys(valid2(this.stored?.values ?? {})),
      updatedAt: this.stored?.updatedAt ?? null
    };
  }
  async save(input, by) {
    const changes = parse(input);
    for (let attempt = 0; ; attempt++) {
      const current = await this.ct.getCustomObject(CONTAINERS.settings, KEY);
      const values = { ...valid2(current?.value.values ?? {}), ...changes };
      try {
        await this.ct.putCustomObject(CONTAINERS.settings, KEY, { values, updatedAt: new Date(this.now()).toISOString(), updatedBy: by }, current?.version ?? 0);
        break;
      } catch (error) {
        if (!(error instanceof CtError && error.isConcurrentModification()) || attempt >= 2) {
          throw error;
        }
      }
    }
    await this.refresh(true);
    return this.view();
  }
};
function pick(config) {
  return {
    captureMode: config.captureMode,
    paymentForm: config.paymentForm,
    savedCards: config.savedCards,
    expressCart: config.expressCart,
    expressProduct: config.expressProduct,
    expressCheckout: config.expressCheckout,
    expressRequiredFields: [...config.expressRequiredFields],
    expressFillableFields: [...config.expressFillableFields]
  };
}
function allowed(key, value) {
  if (LISTS.includes(key)) {
    return Array.isArray(value) && value.length <= 30 && value.every((name) => typeof name === "string" && FIELD_NAME.test(name));
  }
  const choices = CHOICES[key];
  return choices ? typeof value === "string" && choices.includes(value) : typeof value === "boolean";
}
function valid2(values) {
  return Object.fromEntries(SETTING_KEYS.filter((key) => key in values && allowed(key, values[key])).map((key) => [key, values[key]]));
}
function parse(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "invalid_settings", "Send the settings to change as an object.");
  }
  const entries = Object.entries(input);
  const wrong = entries.filter(([key, value]) => !SETTING_KEYS.includes(key) || !allowed(key, value)).map(([key]) => key);
  if (entries.length === 0 || wrong.length > 0) {
    throw new HttpError(400, "invalid_settings", wrong.length > 0 ? `Not a setting or not an allowed value: ${wrong.join(", ")}.` : "Nothing to change.");
  }
  return Object.fromEntries(entries);
}

// src/connector/webhooks.ts
var FAILURE_DELAY_MS = 10 * 6e4;
var RETRY_MINUTES = [1, 5, 15, 30, 60, 120];
var DEDUPE_MS = 3 * 24 * 60 * 6e4;
var Webhooks = class {
  constructor(ctx, renewals) {
    this.ctx = ctx;
    this.renewals = renewals;
  }
  async receive(request) {
    const { ctx } = this;
    const secrets = allWebhookSecrets(ctx.config, ctx.now());
    if (secrets.length === 0) {
      return json(500, { error: "webhook secret not configured" });
    }
    let event;
    try {
      new SignatureVerifier(secrets).verify(request.headers["pay-signature"] ?? "", request.rawBody);
      event = WebhookEvent.fromJson(request.rawBody);
    } catch (error) {
      if (error instanceof InvalidSignature || error instanceof TypeError) {
        ctx.logger.warning("Rejected Pay.com webhook", { error: error.message });
        return json(400, { error: "invalid signature" });
      }
      throw error;
    }
    if (!event.affectsOrderPayment() && !event.affectsRefunds()) {
      return json(200, { received: true });
    }
    const queued = {
      type: event.type,
      sessionId: event.paymentSessionId() ?? "",
      chargeId: event.chargeId() ?? "",
      refundId: event.refundId() ?? "",
      reference: event.reference() ?? "",
      orderId: event.orderId() ?? "",
      attempt: 0,
      dueAt: ctx.now() + (event.isFailure() ? FAILURE_DELAY_MS : 0),
      status: "queued",
      receivedAt: ctx.now()
    };
    const key = objectKey(event.id);
    try {
      await ctx.ct.putCustomObject(CONTAINERS.webhooks, key, queued, 0);
    } catch (error) {
      if (error instanceof CtError && error.isConcurrentModification()) {
        return json(200, { received: true, duplicate: true });
      }
      throw error;
    }
    if (event.isFailure()) {
      return json(200, { received: true, queued: true });
    }
    const outcome = await this.process(key);
    return json(200, { received: true, ...outcome !== null && { outcome } });
  }
  /** Process one queued event; on a miss or an error, queue it again with backoff. */
  async process(key) {
    const { ctx } = this;
    const stored = await ctx.ct.getCustomObject(CONTAINERS.webhooks, key);
    if (!stored || stored.value.status !== "queued") {
      return null;
    }
    const event = stored.value;
    try {
      const payment = await this.find(event);
      if (!payment) {
        const retried = await this.retry(key, stored.version, event);
        const loud = !retried && ["payment_session.completed", "charge.succeeded", "hold.requires_capture"].includes(event.type);
        ctx.logger[loud ? "warning" : "info"](retried ? "Pay.com webhook for a payment not found yet; will retry" : "Pay.com webhook for an unknown payment", {
          event_key: key,
          type: event.type,
          reference: event.reference
        });
        return null;
      }
      const finalized = await this.adopt(payment, event) ?? await finalizePayment(ctx, payment, "webhook", event.sessionId);
      if (REFUND_TYPES.includes(event.type)) {
        await ctx.lock.synchronized(lockKey(payment.id), 1e4, async () => this.syncRefunds(await ctx.payments.get(payment.id), event));
      }
      await ctx.ct.putCustomObject(CONTAINERS.webhooks, key, { ...event, status: "processed" }, stored.version).catch(() => void 0);
      return finalized.outcome;
    } catch (error) {
      ctx.logger.error("Pay.com webhook processing failed", { event_key: key, error: error instanceof Error ? error : String(error) });
      await this.retry(key, stored.version, event);
      return null;
    }
  }
  /** Events due now: what the job processes each run. */
  async processDue(limit = 50) {
    const { ctx } = this;
    const due = await ctx.ct.queryCustomObjects(CONTAINERS.webhooks, [`value(status=${lit("queued")})`, `value(dueAt <= ${ctx.now()})`], { limit, sort: "createdAt asc" });
    for (const item of due.results) {
      await this.process(item.key);
    }
    return due.results.length;
  }
  /** Event ids older than three days: Pay.com no longer retries them. */
  async forgetOld(limit = 100) {
    const { ctx } = this;
    const old = await ctx.ct.queryCustomObjects(CONTAINERS.webhooks, [`value(receivedAt < ${ctx.now() - DEDUPE_MS})`], { limit });
    for (const item of old.results) {
      await ctx.ct.deleteCustomObject(CONTAINERS.webhooks, item.key, item.version).catch(() => void 0);
    }
  }
  async retry(key, version, event) {
    const minutes = RETRY_MINUTES[event.attempt];
    const next = minutes === void 0 ? { ...event, status: "gave_up" } : { ...event, attempt: event.attempt + 1, dueAt: this.ctx.now() + minutes * 6e4 };
    await this.ctx.ct.putCustomObject(CONTAINERS.webhooks, key, next, version).catch(() => void 0);
    return minutes !== void 0;
  }
  /**
   * By the session, then the charge (refunds), then metadata.order_id. The reference only for an
   * event that names no order: it is made from the order number, which another project on the same
   * Pay.com account can use too, and whose webhooks come here as well.
   */
  async find(event) {
    const { payments } = this.ctx;
    return (event.sessionId !== "" ? await payments.bySessionId(event.sessionId) : null) ?? (event.chargeId !== "" ? await payments.byPayComId(event.chargeId) : null) ?? (event.orderId !== "" ? await payments.byId(event.orderId) : event.reference !== "" ? await payments.byReference(event.reference) : null);
  }
  /** A charge of a Recurring Order's payment: recorded when its answer never came, given back when it is a second one. */
  async adopt(payment, event) {
    const { payments, gateway } = this.ctx;
    if (!event.type.startsWith("charge.") || event.chargeId === "" || payments.text(payment, F.source) !== "recurring") {
      return null;
    }
    return this.renewals(payments.account(payment)).adopt(await gateway.snapshotOf(payment), event.chargeId, { cart_id: payments.text(payment, F.cartId) });
  }
  /**
   * The refunds of a charge, read again from Pay.com: one asked for here that was pending at the bank,
   * or whose answer was lost, gets its result; one made in the dashboard is added; one that failed is
   * flagged.
   */
  async syncRefunds(payment, event) {
    const { ctx } = this;
    const { gateway, payments } = ctx;
    const chargeId = event.chargeId !== "" ? event.chargeId : payments.text(payment, F.captureChargeId) || payments.text(payment, F.paymentId);
    if (!chargeId.startsWith("chrg_")) {
      return;
    }
    const pay = ctx.pay(payments.account(payment));
    const charge = await pay.getCharge(chargeId);
    const owner = isJson(charge["metadata"]) ? charge["metadata"]["order_id"] : void 0;
    if (owner !== void 0 && owner !== null && String(owner) !== payment.id) {
      return;
    }
    const charged = Number(charge["amount"] ?? payAmount(payment.amountPlanned));
    const refunds = isJson(charge["refunds"]) && Array.isArray(charge["refunds"]["data"]) ? charge["refunds"]["data"].filter(isJson) : [];
    if (event.refundId && !refunds.some((refund) => refund["id"] === event.refundId)) {
      refunds.push(await pay.getRefund(event.refundId));
    }
    const current = () => payments.get(payment.id);
    for (const refund of refunds) {
      if (PaymentActions.isFailed(refund)) {
        await gateway.recordRefundFailure(await current(), String(refund["id"]), chargeId);
      }
    }
    const voided = payments.list(payment, F.voided);
    if (![F.paymentId, F.captureChargeId, F.chargeId].some((name) => payments.text(payment, name) === chargeId)) {
      const waiting = payment.transactions.find((t) => t.type === "Refund" && t.state === "Pending" && voided.includes(t.interactionId ?? ""));
      if (waiting && Number(charge["amount_refunded"] ?? 0) >= charged) {
        await payments.update(payment, () => [{ action: "changeTransactionState", transactionId: waiting.id, state: "Success" }, payments.note(`The refund of Pay.com charge ${chargeId} went through.`)]);
      }
      return;
    }
    const actions = new PaymentActions(pay, ctx.now);
    for (const asked of payment.transactions.filter((t) => t.type === "Refund" && (t.state === "Initial" || t.state === "Pending" && t.interactionId === void 0))) {
      const made = await actions.findRefund(chargeId, `refund-${asked.id}`);
      if (made) {
        await gateway.recordRefund(await current(), made, chargeId, charged, `Refunded through Pay.com charge ${chargeId} (${String(made["id"])}).`, asked.id);
      }
    }
    for (const refund of refunds.filter((refund2) => refund2["status"] === "succeeded")) {
      const known = (await current()).transactions.some((t) => t.type === "Refund" && t.interactionId === refund["id"]);
      await gateway.recordRefund(await current(), refund, chargeId, charged, known ? `Refund ${String(refund["id"])} went through at the bank.` : `A refund was made in the Pay.com dashboard (${chargeId}).`);
    }
    const refunded = Number(charge["amount_refunded"] ?? 0);
    const missing = refunded - payments.refunded(await current(), ["Success"]);
    if (missing > 0) {
      await gateway.recordRefund(await current(), { id: `${chargeId}-refunded-${refunded}`, amount: missing }, chargeId, charged, `A refund was made in the Pay.com dashboard (${chargeId}).`);
    }
  }
};
var WEBHOOK_EVENT_TYPES = [...ORDER_PAYMENT_TYPES, ...REFUND_TYPES];

// src/connector/container.ts
function createConnector(config, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const payTransport = deps.payTransport ?? fetchTransport();
  const now = deps.now ?? (() => Date.now());
  const logger = new RedactingLogger(deps.logger ?? consoleLogger());
  const ct = new CommercetoolsClient(config.ct, fetchImpl, now);
  const userAgent = `pay-com-commercetools/${CONNECTOR_VERSION} Node/${process.versions.node}`;
  const clients = /* @__PURE__ */ new Map();
  const pay = (account = "") => {
    const name = account || accountOf(config);
    const known = accountCredentials(config, name);
    if (!known || known.credentials.apiKey === "") {
      if (name === accountOf(config)) {
        throw notConfigured(config);
      }
      throw new HttpError(503, "not_configured", `This payment was made in Pay.com's ${name.replace(":", " ")} environment, which has no API key here now.`);
    }
    const key = known.credentials.apiKey;
    let made = clients.get(name);
    if (!made || made.key !== key) {
      made = { key, client: new PayComClient(payTransport, key, known.stack.apiBaseUrl(known.environment), userAgent, deps.sleep) };
      clients.set(name, made);
    }
    return made.client;
  };
  const payments = new Payments(ct, logger, now);
  const cards = new SavedCards(ct, config, pay, logger, now);
  const gateway = new CtOrderGateway(ct, payments, cards, config, pay, logger);
  const lock = new CustomObjectLock(ct, now, deps.sleep);
  const finalizers = /* @__PURE__ */ new WeakMap();
  const ctx = {
    config,
    ct,
    logger,
    now,
    lock,
    payments,
    gateway,
    cards,
    rateLimit: new SessionRateLimit(ct, config.ct.clientSecret, config.sessionLimit, config.sessionWindowMs, now),
    pay,
    finalizer: (account) => {
      const client = pay(account);
      const finalizer = finalizers.get(client) ?? new Finalizer(client, gateway, lock, logger);
      finalizers.set(client, finalizer);
      return finalizer;
    },
    hasKey: (account) => (accountCredentials(config, account ?? "")?.credentials.apiKey ?? "") !== ""
  };
  const renewals = (account) => new RenewalCharger(pay(account), ctx.finalizer(account), gateway, logger, config.ct.projectKey);
  const review = new Review(ctx);
  const modifications = new Modifications(ctx, review);
  gateway.captureAfterOrder = async (payment) => {
    try {
      await modifications.captureDue(payment);
    } catch (error) {
      if (!isNoAnswer(error) && !(error instanceof HttpError)) {
        throw error;
      }
      logger.warning("Pay.com capture after the order had no answer; it is tried again", { payment_id: payment.id });
    }
  };
  const clientFor = (environment) => {
    return pay(`${config.stack.name}:${environment}`);
  };
  const methods = new AccountPaymentMethods(ct, config, clientFor, logger, now);
  const checkout = new Checkout(ctx);
  const webhooks = new Webhooks(ctx, renewals);
  return {
    ctx,
    checkout,
    methods,
    addCard: new AddCard(ctx),
    express: new Express(ctx, checkout),
    modifications,
    review,
    webhooks,
    reconciler: new Reconciler(ctx, webhooks, modifications, renewals),
    recurring: new Recurring(ctx, renewals),
    applePay: new ApplePay(ctx, fetchImpl),
    connect: new ConnectFlow(ctx, deps.secretStore ?? new DeploymentSecretStore(ct, config, deps.env ?? process.env), deps.umTransport ?? fetchTransport(fetchImpl), payTransport, methods),
    events: new Events(ctx, modifications, review),
    settings: new SettingsStore(ct, config, now),
    auth: {
      session: new SessionAuth(ct, config.serviceUrl),
      merchant: new MerchantCenterAuth(config.jwksUrl, config.jwtIssuer, config.ct.projectKey, config.serviceUrl, config.mcAppEntryPoint, fetchImpl, now),
      oauth: new OAuthAuth(ct, config.ct.projectKey, now)
    }
  };
}
function consoleLogger() {
  const write = (level) => (message2, context = {}) => {
    process.stdout.write(`${JSON.stringify({ level, message: message2, ...context, time: (/* @__PURE__ */ new Date()).toISOString() })}
`);
  };
  return { info: write("info"), warning: write("warn"), error: write("error") };
}

// src/connector/http/node.ts
import { createServer } from "node:http";
var MAX_BODY = 1024 * 1024;
function serve(handle, port = Number(process.env["PORT"] ?? 8080)) {
  const server = createServer((req, res) => {
    void read(req).then((rawBody) => handle(toRequest(req, rawBody))).catch(() => ({ status: 413, body: { error: "too_large" } })).then((response) => {
      const text4 = typeof response.body === "string" ? response.body : response.body === void 0 ? "" : JSON.stringify(response.body);
      res.writeHead(response.status, { ...typeof response.body !== "string" && response.body !== void 0 && { "Content-Type": "application/json" }, ...response.headers });
      res.end(text4);
    });
  });
  server.listen(port);
  return server;
}
function toRequest(req, rawBody) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value ?? "";
  }
  const forwarded = (headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() ?? "";
  return { method: (req.method ?? "GET").toUpperCase(), path: url.pathname, query: url.searchParams, headers, rawBody, ip: forwarded || req.socket.remoteAddress || "" };
}
function read(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// src/connector/service-app.ts
function serviceRouter(connector2) {
  const { ctx, auth } = connector2;
  const router2 = new Router(ctx.logger, ctx.config.allowedOrigins).beforeEach(() => connector2.settings.refresh());
  const shopper = (request) => auth.session.verify(request);
  const visitor = (request) => request.ip;
  router2.add("POST", "/payments/session", async (request) => json(200, await connector2.checkout.session(await shopper(request), visitor(request))), { cors: true }).add("POST", "/payments/attach", async (request) => json(200, await connector2.checkout.attach(await shopper(request), bodyOf(request), visitor(request))), { cors: true }).add("POST", "/payments/release", async (request) => json(200, await connector2.checkout.release(await shopper(request))), { cors: true }).add("GET", "/payments/methods", async (request) => {
    await shopper(request);
    return json(200, { environment: ctx.config.environment, options: await connector2.methods.options() });
  }, { cors: true }).add("GET", "/saved-cards", async (request) => {
    const context = await shopper(request);
    return json(200, { savedCards: await ctx.cards.list(await ctx.ct.getCart(context.cartId)) });
  }, { cors: true }).add("DELETE", "/saved-cards/:id", async (request, params) => {
    const context = await shopper(request);
    await ctx.cards.remove(await ctx.ct.getCart(context.cartId), params["id"] ?? "");
    return json(200, { deleted: true });
  }, { cors: true }).add("POST", "/saved-cards/setup", async (request) => json(200, await connector2.addCard.start(await shopper(request), visitor(request))), { cors: true }).add("POST", "/saved-cards/setup/complete", async (request) => json(200, await connector2.addCard.complete(await shopper(request), bodyOf(request))), { cors: true }).add("POST", "/express/session", async (request) => json(200, await connector2.express.session(await shopper(request), bodyOf(request), visitor(request))), { cors: true }).add("POST", "/express/quote", async (request) => json(200, await connector2.express.quote(await shopper(request), bodyOf(request))), { cors: true }).add("POST", "/express/place", async (request) => json(200, await connector2.express.place(await shopper(request), bodyOf(request), visitor(request))), { cors: true }).add("GET", "/operations/config", async (request) => {
    const express = await connector2.express.availability(await shopper(request));
    return json(200, {
      environment: ctx.config.environment,
      sdkUrl: ctx.config.sdkUrl || ctx.config.stack.sdkUrl(ctx.config.environment),
      paymentForm: ctx.config.paymentForm,
      savedCards: ctx.config.savedCards,
      express
    });
  }, { cors: true });
  const back = (find, fallback) => async () => {
    try {
      return redirect(await find());
    } catch (error) {
      ctx.logger.error("Pay.com return failed", { error: error instanceof Error ? error : String(error) });
      return redirect(withQuery(ctx.config.merchantReturnUrl, fallback));
    }
  };
  router2.add("GET", "/payments/return", (request) => back(() => connector2.checkout.returnFrom(request.query.get("t") ?? ""), { result: "unknown" })());
  router2.add("GET", "/saved-cards/return", (request) => back(() => connector2.addCard.returnFrom(request.query.get("t") ?? ""), { cardSaved: "unknown" })());
  router2.add("POST", "/webhooks/pay-com", (request) => connector2.webhooks.receive(request));
  router2.add("GET", ASSOCIATION_PATH, async () => ({ status: 200, headers: { "Content-Type": "text/plain", "Cache-Control": "public, max-age=3600" }, body: await connector2.applePay.association() }));
  router2.add("GET", "/operations/status", async (request) => {
    await auth.merchant.verify(request);
    let status = "UP";
    const checks = [];
    try {
      await ctx.ct.queryPayments([], { limit: 1 });
      checks.push({ name: "commercetools", status: "UP" });
    } catch {
      status = "DOWN";
      checks.push({ name: "commercetools", status: "DOWN" });
    }
    if (ctx.hasKey()) {
      try {
        await ctx.pay().paymentMethodOptions();
        checks.push({ name: "Pay.com", status: "UP" });
      } catch {
        status = "DOWN";
        checks.push({ name: "Pay.com", status: "DOWN" });
      }
    } else {
      status = "DOWN";
      checks.push({ name: "Pay.com", status: "NOT_CONFIGURED" });
    }
    return json(200, { status, timestamp: new Date(ctx.now()).toISOString(), version: CONNECTOR_VERSION, checks });
  }).add("GET", "/operations/payment-components", async (request) => {
    await auth.merchant.verify(request);
    return json(200, await connector2.methods.components());
  }).add("POST", "/operations/payment-intents/:id", async (request, params) => {
    await auth.oauth.verify(request, ["manage_project", "manage_checkout_payment_intents"]);
    const body = bodyOf(request);
    const actions = Array.isArray(body["actions"]) ? body["actions"] : [];
    if (actions.length !== 1) {
      throw new HttpError(400, "one_action", "Send exactly one action.");
    }
    const action = actions[0];
    const id = params["id"] ?? "";
    const payment = await ctx.payments.byId(id);
    if (!payment) {
      throw new HttpError(404, "payment_not_found", "No Pay.com payment with that id.");
    }
    const requested = action["amount"];
    const money = isAmount(requested) ? { centAmount: requested.centAmount, currencyCode: requested.currencyCode, fractionDigits: payment.amountPlanned.fractionDigits } : null;
    if (money && money.currencyCode !== payment.amountPlanned.currencyCode) {
      throw new HttpError(400, "currency_mismatch", "The amount must be in the payment's currency.");
    }
    let outcome;
    switch (action["action"]) {
      case "capturePayment":
        outcome = await connector2.modifications.capture(id, money);
        break;
      case "refundPayment":
        outcome = await connector2.modifications.refund(id, money);
        break;
      case "cancelPayment":
        outcome = await connector2.modifications.cancel(id);
        break;
      case "reversePayment":
        outcome = await connector2.modifications.reverse(id);
        break;
      default:
        throw new HttpError(400, "unsupported_action", "Operation not supported.");
    }
    if (outcome === "unknown") {
      throw new HttpError(409, "outcome_unknown", OUTCOME_UNKNOWN);
    }
    return json(200, { outcome });
  }).add("POST", "/operations/transactions", async (request) => {
    await auth.oauth.verify(request, ["manage_project", "manage_checkout_transactions"]);
    return json(201, await connector2.recurring.transaction(bodyOf(request)));
  }).add("GET", "/operations/review", async (request) => {
    await adminOrScope(request, auth.merchant, auth.oauth, ["manage_project", "manage_orders", "manage_payments", "view_payments"], "view");
    return json(200, { payments: await connector2.review.held() });
  }).add("POST", "/operations/review/:id", async (request, params) => {
    const by = await adminOrScope(request, auth.merchant, auth.oauth, ["manage_project", "manage_orders", "manage_payments"], "manage");
    const decision = bodyOf(request)["decision"];
    if (decision !== "accept" && decision !== "deny") {
      throw new HttpError(400, "invalid_decision", 'Decide "accept" or "deny".');
    }
    return json(200, await connector2.review.decide(params["id"] ?? "", decision, by));
  }).add("GET", "/operations/apple-pay/domains", async (request) => {
    await adminOrScope(request, auth.merchant, auth.oauth, ["manage_project"], "view");
    return json(200, { domains: await connector2.applePay.domains() });
  }).add("POST", "/operations/apple-pay/domains", async (request) => {
    await adminOrScope(request, auth.merchant, auth.oauth, ["manage_project"], "manage");
    return json(200, await connector2.applePay.register(bodyOf(request)["domains"]));
  });
  router2.add("GET", "/operations/connect/status", async (request) => {
    await auth.merchant.verify(request, "view");
    return json(200, connector2.connect.status());
  }).add("POST", "/operations/connect/start", async (request) => {
    const user = await auth.merchant.verify(request, "manage");
    return json(200, await connector2.connect.start(user.userId, bodyOf(request)["environments"]));
  }).add("POST", "/operations/connect/disconnect", async (request) => {
    const user = await auth.merchant.verify(request, "manage");
    return json(200, await connector2.connect.disconnect(bodyOf(request)["environment"], user.userId));
  }).add("GET", "/operations/payment-methods", async (request) => {
    await auth.merchant.verify(request, "view");
    return json(200, await connector2.methods.view());
  }).add("POST", "/operations/payment-methods/refresh", async (request) => {
    const user = await auth.merchant.verify(request, "manage");
    const missing = noKey(ctx.config);
    if (missing) {
      throw new HttpError(409, "no_key", missing.message, { reason: missing.reason });
    }
    const read2 = await connector2.methods.refresh(ctx.config.environment);
    ctx.logger.info("Pay.com account's payment methods read", { by: user.userId, read: read2 });
    return json(200, await connector2.methods.view());
  }).add("GET", "/operations/settings", async (request) => {
    await auth.merchant.verify(request, "view");
    return json(200, connector2.settings.view());
  }).add("POST", "/operations/settings", async (request) => {
    const user = await auth.merchant.verify(request, "manage");
    const saved = await connector2.settings.save(bodyOf(request)["settings"], user.userId);
    ctx.logger.info("Pay.com settings changed", { by: user.userId, settings: saved.setInMerchantCenter.join(",") });
    return json(200, saved);
  }).add("GET", "/connect/return", async (request) => redirect(await connector2.connect.complete(request.query)));
  router2.add("GET", "/health", async () => json(200, { ok: true, configured: activeCredentials(ctx.config).apiKey !== "" }));
  return router2;
}
function isAmount(value) {
  return !!value && typeof value === "object" && Number.isInteger(value.centAmount) && typeof value.currencyCode === "string";
}

// src/service/main.ts
var connector = createConnector(loadConfig(process.env), { env: process.env });
var router = serviceRouter(connector);
serve((request) => router.handle(request));
