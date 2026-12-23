import { buildApiUrl, executeHttpClientRequest } from '@commercetools-frontend/application-shell-connectors'
import type { Send } from './connector'

/**
 * Calls the connector through Merchant Center's /proxy/forward-to: the Merchant Center session
 * authenticates the browser, and the proxy signs a 60-second exchange token for the connector,
 * audienced to the exact URL (forward-url-full-path) and carrying the user's permissions, which
 * the connector checks. Nothing else is a credential: no key, no token in the application.
 */
export function forwardTo(serviceUrl: string, fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Send {
  const base = serviceUrl.replace(/\/+$/, '')
  return async (method, path, body) => {
    if (!/^https:\/\//.test(base)) {
      throw new Error('PAY_COM_SERVICE_URL must be the connector service\'s https URL.')
    }
    return executeHttpClientRequest<{ status: number; body: unknown }>(
      async options => {
        const response = await fetchImpl(buildApiUrl('/proxy/forward-to'), {
          method,
          credentials: options.credentials,
          headers: { ...options.headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
          ...(body !== undefined && { body: JSON.stringify(body) })
        })
        const text = await response.text()
        let parsed: unknown = null
        try {
          parsed = text === '' ? null : JSON.parse(text)
        } catch {
          parsed = null
        }
        return { data: { status: response.status, body: parsed }, statusCode: response.status, getHeader: name => response.headers.get(name) }
      },
      { forwardToConfig: { uri: `${base}${path}`, version: 'v2', audiencePolicy: 'forward-url-full-path', includeUserPermissions: true } }
    )
  }
}
