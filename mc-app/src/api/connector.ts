/**
 * The connector's Merchant Center routes, as the Pay.com application calls them. `send` reaches
 * the connector through Merchant Center's forward-to proxy (forward-to.ts); the connector checks
 * the exchange token the proxy signs, so nothing here carries a credential of its own.
 */

export type Environment = 'live' | 'sandbox'

export interface EnvironmentStatus {
  connected: boolean
  /** The key's last four characters, never the key. */
  keyHint: string
  merchant: string
  merchantId: string
  webhook: boolean
  /** The key was connected from this deployment (not a copy of it). */
  connectedHere: boolean
  /** Entered by hand in the deployment's configuration, not through Connect. */
  manual: boolean
}

export interface ConnectStatus {
  stack: string
  environment: Environment
  connectAvailable: boolean
  /** The active environment has no key: which one is missing and the ways out, in words. */
  noKey?: string | null
  noKeyReason?: 'not_connected' | 'no_sandbox_key' | 'no_live_key' | null
  /** The deployment's configuration names of each environment's key. */
  keyNames?: Record<Environment, string>
  environments: Record<Environment, EnvironmentStatus>
}

/** The merchant's Pay.com account's payment methods in the active environment. */
export interface MethodsView {
  stack: string
  environment: Environment
  /** In Pay.com's order; null when never read. */
  methods: Array<{ type: string; name: string }> | null
  /** When they were read (ISO), or null. */
  readAt: string | null
  /** Why the last read failed, or null. */
  error: string | null
  noKey: string | null
}

export interface Health {
  status: 'UP' | 'DOWN'
  checks: Array<{ name: string; status: string }>
}

export type CaptureMode = 'automatic' | 'after_order' | 'manual'

export interface Settings {
  captureMode: CaptureMode
  paymentForm: 'dropin' | 'fields'
  savedCards: boolean
  expressCart: boolean
  expressProduct: boolean
  /** Express buttons at the top of the checkout, above the shopper's details. */
  expressCheckout: boolean
  /** Checkout fields the storefront requires; one the wallet sheet can't fill hides express. */
  expressRequiredFields: string[]
  /** Required fields the shop fills another way. */
  expressFillableFields: string[]
}

export interface SettingsView {
  settings: Settings
  /** What the deployment's configuration says, for anything not set here. */
  deployment: Settings
  setInMerchantCenter: Array<keyof Settings>
  updatedAt: string | null
}

export interface DomainFailure {
  domain_name?: string
  reason?: string
  [key: string]: unknown
}

export interface HeldPayment {
  id: string
  amount: { centAmount: number; currencyCode: string; fractionDigits: number }
  orderNumber: string
  orderId: string | null
  reason: string
  method: string
  createdAt: string
}

export type Send = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<{ status: number; body: unknown }>

/** A refusal from the connector, with the message it gave (safe to show), or an unreachable one. */
export class ConnectorError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'ConnectorError'
  }
}

export type ConnectorApi = ReturnType<typeof connectorApi>

export function connectorApi(send: Send) {
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let reply: { status: number; body: unknown }
    try {
      reply = await send(method, path, body)
    } catch {
      throw new ConnectorError(0, 'unreachable', 'The Pay.com connector could not be reached. Check that it is deployed and that PAY_COM_SERVICE_URL names its service.')
    }
    if (reply.status >= 400) {
      const answer = reply.body && typeof reply.body === 'object' ? (reply.body as { error?: unknown; message?: unknown }) : {}
      throw new ConnectorError(reply.status, typeof answer.error === 'string' ? answer.error : 'failed', typeof answer.message === 'string' ? answer.message : 'Something went wrong. Please try again.')
    }
    return reply.body as T
  }

  return {
    health: () => call<Health>('GET', '/operations/status'),
    connectStatus: () => call<ConnectStatus>('GET', '/operations/connect/status'),
    connect: (environments: Environment[]) => call<{ authorizeUrl: string }>('POST', '/operations/connect/start', { environments }),
    disconnect: (environment: Environment) => call<{ disconnected: Environment }>('POST', '/operations/connect/disconnect', { environment }),
    settings: () => call<SettingsView>('GET', '/operations/settings'),
    saveSettings: (settings: Partial<Settings>) => call<SettingsView>('POST', '/operations/settings', { settings }),
    applePayDomains: () => call<{ domains: string[] }>('GET', '/operations/apple-pay/domains'),
    registerApplePayDomains: (domains: string[]) => call<{ registered: string[]; failures: DomainFailure[] }>('POST', '/operations/apple-pay/domains', { domains }),
    paymentMethods: () => call<MethodsView>('GET', '/operations/payment-methods'),
    refreshPaymentMethods: () => call<MethodsView>('POST', '/operations/payment-methods/refresh'),
    heldPayments: () => call<{ payments: HeldPayment[] }>('GET', '/operations/review'),
    decide: (paymentId: string, decision: 'accept' | 'deny') => call<{ state: string }>('POST', `/operations/review/${encodeURIComponent(paymentId)}`, { decision })
  }
}
