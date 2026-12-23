import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import Card from '@commercetools-uikit/card'
import CheckboxInput from '@commercetools-uikit/checkbox-input'
import { ContentNotification } from '@commercetools-uikit/notifications'
import PrimaryButton from '@commercetools-uikit/primary-button'
import SecondaryButton from '@commercetools-uikit/secondary-button'
import SelectField from '@commercetools-uikit/select-field'
import Spacings from '@commercetools-uikit/spacings'
import Text from '@commercetools-uikit/text'
import TextField from '@commercetools-uikit/text-field'
import { type ConnectorApi, ConnectorError, type Environment, type HeldPayment, type MethodsView, type Settings, type SettingsView } from '../api/connector'
import { connectResult, describeFailure, formatAmount, parseDomains, safeAuthorizeUrl } from '../model'

export interface PayComContextValue {
  api: ConnectorApi
  /** The user has the application's Manage permission (the connector checks it again). */
  canManage: boolean
  /** Sends the browser to Pay.com's sign-in to connect. */
  navigate: (url: string) => void
  /** This page's query string, where /connect/return leaves its result. */
  search: string
}

export const PayComContext = createContext<PayComContextValue | null>(null)

function usePayCom(): PayComContextValue {
  const value = useContext(PayComContext)
  if (!value) {
    throw new Error('PayComContext is missing.')
  }
  return value
}

function messageOf(error: unknown): string {
  return error instanceof ConnectorError ? error.message : 'Something went wrong. Please try again.'
}

function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true })
  const reload = useCallback(async () => {
    setState(current => ({ ...current, loading: true }))
    try {
      setState({ data: await load(), error: null, loading: false })
    } catch (error) {
      setState({ data: null, error: messageOf(error), loading: false })
    }
  }, [load])
  useEffect(() => {
    void reload()
  }, [reload])
  return { ...state, reload }
}

type Notice = { type: 'success' | 'error' | 'info' | 'warning'; message: string } | null

function Section(props: { title: string; children: ReactNode; notice?: Notice }) {
  return (
    <Card theme="light" insetScale="l">
      <Spacings.Stack scale="m">
        <Text.Headline as="h2">{props.title}</Text.Headline>
        {props.notice ? <ContentNotification type={props.notice.type}>{props.notice.message}</ContentNotification> : null}
        {props.children}
      </Spacings.Stack>
    </Card>
  )
}

const ENVIRONMENTS: Environment[] = ['live', 'sandbox']
const LABEL: Record<Environment, string> = { live: 'Live', sandbox: 'Sandbox' }

/** Connect with Pay.com: both environments in one sign-in, which account each holds, disconnect. */
export function ConnectSection() {
  const { api, canManage, navigate, search } = usePayCom()
  const load = useCallback(async () => {
    const [status, health] = await Promise.all([api.connectStatus(), api.health().catch(() => null)])
    return { status, health }
  }, [api])
  const { data, error, loading, reload } = useLoad(load)
  const [notice, setNotice] = useState<Notice>(() => connectResult(search))
  const [busy, setBusy] = useState(false)

  const connect = async (environments: Environment[]) => {
    setBusy(true)
    try {
      const { authorizeUrl } = await api.connect(environments)
      const url = safeAuthorizeUrl(authorizeUrl)
      if (!url) {
        throw new ConnectorError(502, 'bad_redirect', 'Pay.com did not answer as expected. Please try again.')
      }
      navigate(url)
    } catch (failure) {
      setNotice({ type: 'error', message: messageOf(failure) })
      setBusy(false)
    }
  }
  const disconnect = async (environment: Environment) => {
    setBusy(true)
    try {
      await api.disconnect(environment)
      setNotice({ type: 'success', message: `${LABEL[environment]} disconnected. The deployment redeploys without its key.` })
      await reload()
    } catch (failure) {
      setNotice({ type: 'error', message: messageOf(failure) })
    } finally {
      setBusy(false)
    }
  }

  const status = data?.status
  const payCom = data?.health?.checks.find(check => check.name === 'Pay.com')?.status
  // Without a key, say which environment has none (the connector's words), not just "no key".
  const answer = payCom === 'UP' ? 'answers with this key' : payCom === 'NOT_CONFIGURED' ? (status?.noKey ? '' : 'has no key yet') : 'refused the key or could not be reached'
  const keyNames = status?.keyNames ? `${status.keyNames.live} and ${status.keyNames.sandbox}` : 'the API keys'
  return (
    <Section title="Pay.com account" notice={error ? { type: 'error', message: error } : notice}>
      {loading && !status ? <Text.Detail>Loading…</Text.Detail> : null}
      {status ? (
        <Spacings.Stack scale="s">
          <Text.Body>
            Payments use the {LABEL[status.environment].toLowerCase()} environment.
            {payCom && answer !== '' ? ` Pay.com ${answer}.` : ''}
          </Text.Body>
          {status.noKey ? <ContentNotification type="warning">{status.noKey}</ContentNotification> : null}
          {ENVIRONMENTS.map(environment => {
            const item = status.environments[environment]
            return (
              <Spacings.Inline key={environment} scale="m" alignItems="center" justifyContent="space-between">
                <Spacings.Stack scale="xs">
                  <Text.Subheadline as="h4">{LABEL[environment]}</Text.Subheadline>
                  <Text.Detail data-testid={`connect-${environment}`}>
                    {item.connected
                      ? `${item.merchant || 'Connected'}${item.merchantId ? ` (${item.merchantId})` : ''}, key ${item.keyHint}${item.webhook ? ', webhook set up' : ', no webhook secret'}${item.manual ? ', entered in the deployment' : ''}`
                      : 'Not connected'}
                  </Text.Detail>
                  {item.connected && !item.connectedHere ? (
                    <Text.Detail tone="warning">This key was connected from another deployment (a copy). Disconnecting here only forgets it; it stays active there.</Text.Detail>
                  ) : null}
                </Spacings.Stack>
                {canManage && item.connected ? <SecondaryButton label={`Disconnect ${LABEL[environment].toLowerCase()}`} isDisabled={busy} onClick={() => void disconnect(environment)} /> : null}
              </Spacings.Inline>
            )
          })}
          {canManage ? (
            status.connectAvailable ? (
              <Spacings.Inline scale="s">
                <PrimaryButton label="Connect with Pay.com" isDisabled={busy} onClick={() => void connect(ENVIRONMENTS)} />
                <SecondaryButton label="Sandbox only" isDisabled={busy} onClick={() => void connect(['sandbox'])} />
              </Spacings.Inline>
            ) : (
              <Text.Detail tone="secondary">Set {keyNames} in the deployment's secured configuration.</Text.Detail>
            )
          ) : null}
        </Spacings.Stack>
      ) : null}
    </Section>
  )
}

/** "vatNumber, custom.deliveryDate" as the connector takes it; a trailing comma keeps typing possible. */
function fieldNames(input: string): string[] {
  const names = input.split(',').map(name => name.trim())
  return names.filter((name, index) => name !== '' || index === names.length - 1)
}

const CAPTURE_OPTIONS = [
  { value: 'automatic', label: 'Capture at once' },
  { value: 'after_order', label: 'Authorize, capture once the order exists' },
  { value: 'manual', label: 'Authorize only; capture on fulfilment or from the order' }
]
const FORM_OPTIONS = [
  { value: 'fields', label: 'Card fields and the shop\'s own method list' },
  { value: 'dropin', label: 'Pay.com drop-in' }
]

/** Capture mode, payment form, saved cards and express checkout, over the deployment's configuration. */
export function SettingsSection() {
  const { api, canManage } = usePayCom()
  const { data, error, loading } = useLoad(api.settings)
  const [draft, setDraft] = useState<Settings | null>(null)
  const [saved, setSaved] = useState<SettingsView | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  const view = saved ?? data
  const current = draft ?? view?.settings ?? null
  const change = <K extends keyof Settings>(key: K, value: Settings[K]) => setDraft(before => ({ ...(before ?? (view?.settings as Settings)), [key]: value }))

  const save = async () => {
    if (!view || !current) {
      return
    }
    const cleaned: Settings = { ...current, expressRequiredFields: current.expressRequiredFields.filter(Boolean), expressFillableFields: current.expressFillableFields.filter(Boolean) }
    const changes = Object.fromEntries(
      Object.entries(cleaned).filter(([key, value]) => JSON.stringify(view.settings[key as keyof Settings]) !== JSON.stringify(value))
    ) as Partial<Settings>
    if (Object.keys(changes).length === 0) {
      setNotice({ type: 'info', message: 'Nothing changed.' })
      return
    }
    setBusy(true)
    try {
      const result = await api.saveSettings(changes)
      setSaved(result)
      setDraft(null)
      setNotice({ type: 'success', message: 'Saved. Checkouts use the new settings within a minute.' })
    } catch (failure) {
      setNotice({ type: 'error', message: messageOf(failure) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Payment settings" notice={error ? { type: 'error', message: error } : notice}>
      {loading && !current ? <Text.Detail>Loading…</Text.Detail> : null}
      {current && view ? (
        <Spacings.Stack scale="m">
          <SelectField
            title="Capture"
            name="captureMode"
            value={current.captureMode}
            options={CAPTURE_OPTIONS}
            isReadOnly={!canManage}
            onChange={event => change('captureMode', event.target.value as Settings['captureMode'])}
          />
          <SelectField
            title="Payment form"
            name="paymentForm"
            value={current.paymentForm}
            options={FORM_OPTIONS}
            isReadOnly={!canManage}
            onChange={event => change('paymentForm', event.target.value as Settings['paymentForm'])}
          />
          <CheckboxInput isChecked={current.savedCards} isDisabled={!canManage} onChange={event => change('savedCards', event.target.checked)}>
            Saved cards for signed-in customers
          </CheckboxInput>
          <CheckboxInput isChecked={current.expressCart} isDisabled={!canManage} onChange={event => change('expressCart', event.target.checked)}>
            Express checkout (Apple Pay, Google Pay) on the cart
          </CheckboxInput>
          <CheckboxInput isChecked={current.expressProduct} isDisabled={!canManage} onChange={event => change('expressProduct', event.target.checked)}>
            Express checkout on product pages
          </CheckboxInput>
          <CheckboxInput isChecked={current.expressCheckout} isDisabled={!canManage} onChange={event => change('expressCheckout', event.target.checked)}>
            Express checkout at the top of the checkout
          </CheckboxInput>
          <TextField
            title="Checkout fields the wallet can't fill"
            name="expressRequiredFields"
            value={current.expressRequiredFields.join(', ')}
            placeholder="vatNumber, custom.deliveryDate"
            description="Fields the storefront requires before an order beyond name, email, phone and addresses. Express checkout hides while one is listed."
            isReadOnly={!canManage}
            onChange={event => change('expressRequiredFields', fieldNames(event.target.value))}
          />
          <TextField
            title="Fields the shop fills itself"
            name="expressFillableFields"
            value={current.expressFillableFields.join(', ')}
            description="Required fields that get a default or are set by an API Extension, so they don't hide express checkout."
            isReadOnly={!canManage}
            onChange={event => change('expressFillableFields', fieldNames(event.target.value))}
          />
          <Text.Detail tone="secondary">
            {view.setInMerchantCenter.length > 0 ? `Set here: ${view.setInMerchantCenter.join(', ')}. ` : ''}Anything not set here follows the deployment's configuration.
          </Text.Detail>
          {canManage ? <PrimaryButton label="Save settings" isDisabled={busy} onClick={() => void save()} /> : null}
        </Spacings.Stack>
      ) : null}
    </Section>
  )
}

/**
 * The payment methods of the merchant's Pay.com account, which become the storefront's payment
 * options: the list the connector read for the active environment, when, why the last read failed,
 * and Refresh. The connector reads it again after connecting, once a day, and when a redeploy
 * brings a key it has no list for.
 */
export function PaymentMethodsSection() {
  const { api, canManage } = usePayCom()
  const { data, error, loading } = useLoad(api.paymentMethods)
  const [refreshed, setRefreshed] = useState<MethodsView | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  const view = refreshed ?? data

  const refresh = async () => {
    setBusy(true)
    try {
      const result = await api.refreshPaymentMethods()
      setRefreshed(result)
      setNotice(result.error ? { type: 'error', message: `Pay.com's list could not be read: ${result.error} The list below is the last one read.` } : { type: 'success', message: 'Read from Pay.com.' })
    } catch (failure) {
      setNotice({ type: 'error', message: messageOf(failure) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Your payment methods" notice={error ? { type: 'error', message: error } : notice}>
      <Text.Detail tone="secondary">
        What your Pay.com account offers{view ? ` in the ${LABEL[view.environment].toLowerCase()} environment` : ''}. Each method is a payment option of its own at checkout; Apple Pay and Google Pay show where your account has them set up, and each cart's Pay.com session decides which options show. A method that needs details from the shopper, such as a BLIK code or a bank, asks for them at checkout.
      </Text.Detail>
      {loading && !view ? <Text.Detail>Loading…</Text.Detail> : null}
      {view ? (
        <Spacings.Stack scale="s">
          {view.noKey ? <Text.Detail tone="warning">{view.noKey}</Text.Detail> : null}
          <Text.Body data-testid="payment-methods">
            {view.methods === null ? 'Not read yet.' : view.methods.length > 0 ? view.methods.map(method => method.name).join(', ') : 'Pay.com listed none.'}
          </Text.Body>
          <Text.Detail tone="secondary" data-testid="payment-methods-read">
            {view.readAt ? `Read ${new Date(view.readAt).toLocaleString()}.` : 'Never read.'} Read again once a day and when a key changes.
          </Text.Detail>
          {view.error ? <Text.Detail tone="critical" data-testid="payment-methods-error">The last read failed: {view.error}</Text.Detail> : null}
          {canManage ? <SecondaryButton label="Refresh" isDisabled={busy || view.noKey !== null} onClick={() => void refresh()} /> : null}
        </Spacings.Stack>
      ) : null}
    </Section>
  )
}

/** Apple Pay: the storefront domains registered with Pay.com in the active environment, and adding more. */
export function ApplePaySection() {
  const { api, canManage } = usePayCom()
  const { data, error, loading, reload } = useLoad(api.applePayDomains)
  const [input, setInput] = useState('')
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)

  const register = async () => {
    const { domains, invalid } = parseDomains(input)
    if (invalid.length > 0 || domains.length === 0) {
      setNotice({ type: 'error', message: invalid.length > 0 ? `Not a domain: ${invalid.join(', ')}. Enter names like shop.example.com, without https:// or paths.` : 'Enter a storefront domain.' })
      return
    }
    setBusy(true)
    try {
      const result = await api.registerApplePayDomains(domains)
      if (result.failures.length > 0) {
        setNotice({ type: 'error', message: `Apple could not verify: ${result.failures.map(describeFailure).join('; ')}. Check that the storefront serves the association file.` })
      } else {
        setNotice({ type: 'success', message: `Registered ${result.registered.join(', ')}.` })
        setInput('')
        await reload()
      }
    } catch (failure) {
      setNotice({ type: 'error', message: messageOf(failure) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Apple Pay domains" notice={error ? { type: 'error', message: error } : notice}>
      <Text.Detail tone="secondary">
        Each storefront domain serves /.well-known/apple-developer-merchantid-domain-association from this connector, then is registered here. Sandbox and live register separately.
      </Text.Detail>
      {loading && !data ? <Text.Detail>Loading…</Text.Detail> : null}
      {data ? <Text.Body data-testid="apple-pay-domains">{data.domains.length > 0 ? data.domains.join(', ') : 'No domains registered yet.'}</Text.Body> : null}
      {canManage ? (
        <Spacings.Inline scale="s" alignItems="flex-end">
          <TextField title="Storefront domains" name="domains" value={input} placeholder="shop.example.com" onChange={event => setInput(event.target.value)} />
          <PrimaryButton label="Register" isDisabled={busy} onClick={() => void register()} />
        </Spacings.Inline>
      ) : null}
    </Section>
  )
}

/** Payments the connector held for review (an amount mismatch, a dispute, a refund at Pay.com first). */
export function ReviewSection() {
  const { api, canManage } = usePayCom()
  const { data, error, loading, reload } = useLoad(api.heldPayments)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)

  const decide = async (payment: HeldPayment, decision: 'accept' | 'deny') => {
    setBusy(true)
    try {
      await api.decide(payment.id, decision)
      setNotice({ type: 'success', message: decision === 'accept' ? `Accepted ${payment.orderNumber || payment.id}: the order proceeds.` : `Denied ${payment.orderNumber || payment.id}: the payment was given back and the order cancelled.` })
      setConfirming(null)
      await reload()
    } catch (failure) {
      setNotice({ type: 'error', message: messageOf(failure) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Held payments" notice={error ? { type: 'error', message: error } : notice}>
      {loading && !data ? <Text.Detail>Loading…</Text.Detail> : null}
      {data && data.payments.length === 0 ? <Text.Body>No payments are waiting for a decision.</Text.Body> : null}
      {data?.payments.map(payment => (
        <Spacings.Inline key={payment.id} scale="m" alignItems="center" justifyContent="space-between">
          <Spacings.Stack scale="xs">
            <Text.Subheadline as="h4">
              {payment.orderNumber ? `Order ${payment.orderNumber}` : `Payment ${payment.id}`} · {formatAmount(payment.amount)}
            </Text.Subheadline>
            <Text.Detail>{payment.reason || 'Held for review.'}</Text.Detail>
            <Text.Detail tone="secondary">
              {payment.method ? `${payment.method}, ` : ''}
              {new Date(payment.createdAt).toLocaleString()}
              {payment.orderId ? '' : ', no order yet'}
            </Text.Detail>
          </Spacings.Stack>
          {canManage ? (
            confirming === payment.id ? (
              <Spacings.Inline scale="s" alignItems="center">
                <Text.Detail>Refund or release it, and cancel the order?</Text.Detail>
                <PrimaryButton tone="critical" label="Deny payment" isDisabled={busy} onClick={() => void decide(payment, 'deny')} />
                <SecondaryButton label="Keep it held" isDisabled={busy} onClick={() => setConfirming(null)} />
              </Spacings.Inline>
            ) : (
              <Spacings.Inline scale="s">
                <PrimaryButton label="Accept" isDisabled={busy} onClick={() => void decide(payment, 'accept')} />
                <SecondaryButton label="Deny" isDisabled={busy} onClick={() => setConfirming(payment.id)} />
              </Spacings.Inline>
            )
          ) : null}
        </Spacings.Inline>
      ))}
    </Section>
  )
}

export function PayComPage() {
  return (
    <Spacings.Stack scale="l">
      <Text.Headline as="h1">Pay.com</Text.Headline>
      <ConnectSection />
      <PaymentMethodsSection />
      <SettingsSection />
      <ApplePaySection />
      <ReviewSection />
    </Spacings.Stack>
  )
}
