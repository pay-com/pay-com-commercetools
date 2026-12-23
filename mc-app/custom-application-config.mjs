import { entryPointUriPathToPermissionKeys } from '@commercetools-frontend/application-shell/ssr'

// Connect sets these from connect.yaml (mc-app's configuration) and provides APPLICATION_URL. For
// `mc-scripts start`, put them in a local .env.
const entryPointUriPath = process.env.ENTRY_POINT_URI_PATH || 'pay-com'
const PERMISSIONS = entryPointUriPathToPermissionKeys(entryPointUriPath)

/**
 * @type {import('@commercetools-frontend/application-config').ConfigOptionsForCustomApplication}
 */
const config = {
  name: 'Pay.com',
  description: 'Connect with Pay.com, payment settings, Apple Pay domains and held payments.',
  entryPointUriPath,
  cloudIdentifier: process.env.CLOUD_IDENTIFIER || 'gcp-eu',
  env: {
    development: {
      initialProjectKey: process.env.CTP_PROJECT_KEY || 'my-project-key'
    },
    production: {
      applicationId: process.env.CUSTOM_APPLICATION_ID || 'not-registered',
      url: process.env.APPLICATION_URL || 'http://localhost:3001'
    }
  },
  // The connector's service application: every call goes to it through the forward-to proxy.
  additionalEnv: {
    payComServiceUrl: process.env.PAY_COM_SERVICE_URL || ''
  },
  // The application calls only the connector; the scopes are what its View and Manage permissions mean.
  oAuthScopes: {
    view: ['view_payments'],
    manage: ['manage_payments']
  },
  icon: '${path:@commercetools-frontend/assets/application-icons/settings.svg}',
  mainMenuLink: {
    defaultLabel: 'Pay.com',
    labelAllLocales: [],
    permissions: [PERMISSIONS.View]
  },
  submenuLinks: []
}

export default config
