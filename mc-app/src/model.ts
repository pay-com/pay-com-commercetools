import type { DomainFailure, HeldPayment } from './api/connector'

/** The amount of a held payment in its currency: centAmount in the currency's own minor units. */
export function formatAmount(amount: HeldPayment['amount'], locale = 'en'): string {
  const digits = amount.fractionDigits
  const value = String(Math.abs(amount.centAmount)).padStart(digits + 1, '0')
  const decimal = digits > 0 ? `${value.slice(0, -digits)}.${value.slice(-digits)}` : value
  const number = Number(`${amount.centAmount < 0 ? '-' : ''}${decimal}`)
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: amount.currencyCode, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
  } catch {
    return `${decimal} ${amount.currencyCode}`
  }
}

/** Storefront domains from what the merchant typed: one per line or comma, without https:// or paths. */
export function parseDomains(input: string): { domains: string[]; invalid: string[] } {
  const names = [...new Set(input.split(/[\s,]+/).map(name => name.trim().toLowerCase()).filter(Boolean))]
  const pattern = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
  return { domains: names.filter(name => pattern.test(name)), invalid: names.filter(name => !pattern.test(name)) }
}

/** Pay.com's answer for a domain Apple couldn't check: which one, and why. */
export function describeFailure(failure: DomainFailure): string {
  const domain = typeof failure.domain_name === 'string' ? failure.domain_name : typeof failure['domain'] === 'string' ? failure['domain'] : ''
  const reason = typeof failure.reason === 'string' ? failure.reason : typeof failure['message'] === 'string' ? failure['message'] : 'Apple could not verify it.'
  return domain !== '' ? `${domain}: ${reason}` : reason
}

/** Only an https page (Pay.com's sign-in) is a place to send the merchant to connect. */
export function safeAuthorizeUrl(url: unknown): string | null {
  if (typeof url !== 'string') {
    return null
  }
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && /(^|\.)localhost$/.test(parsed.hostname)) ? parsed.toString() : null
  } catch {
    return null
  }
}

/** What the connector's /connect/return said, from ?pay_com_connect= on this page. */
export function connectResult(search: string): { type: 'success' | 'error'; message: string } | null {
  const result = new URLSearchParams(search).get('pay_com_connect')
  if (result === null) {
    return null
  }
  if (result === 'connected') {
    return { type: 'success', message: 'Connected with Pay.com. The new keys are live once the deployment has redeployed.' }
  }
  const reasons: Record<string, string> = {
    expired: 'The connection request expired or was already used. Please connect again.',
    access_denied: 'Connecting was cancelled at Pay.com.',
    not_stored: 'commercetools could not store the new keys, so nothing changed. Wait until the deployment is done, then connect again.'
  }
  return { type: 'error', message: reasons[result] ?? 'Pay.com could not connect this shop. Please try again.' }
}
