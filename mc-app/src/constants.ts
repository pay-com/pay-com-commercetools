import { entryPointUriPathToPermissionKeys } from '@commercetools-frontend/application-shell/ssr'
import type { ApplicationWindow } from '@commercetools-frontend/constants'

declare let window: ApplicationWindow

/** The entry point Connect deployed the application with (ENTRY_POINT_URI_PATH). */
export const entryPointUriPath = typeof window !== 'undefined' && window.app?.entryPointUriPath ? window.app.entryPointUriPath : 'pay-com'

/** ViewPayCom and ManagePayCom for the default entry point: the connector checks the same ones. */
export const PERMISSIONS = entryPointUriPathToPermissionKeys(entryPointUriPath)
