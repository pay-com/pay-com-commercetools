import { lazy } from 'react'
import { ApplicationShell, setupGlobalErrorListener } from '@commercetools-frontend/application-shell'
import type { ApplicationWindow } from '@commercetools-frontend/constants'

declare let window: ApplicationWindow

const AsyncApplication = lazy(() => import('./application'))

// Before anything renders, so errors while mounting are caught too.
setupGlobalErrorListener()

// English only: the labels are in the components.
const loadMessages = async () => ({})

export default function EntryPoint() {
  return (
    <ApplicationShell enableReactStrictMode environment={window.app} applicationMessages={loadMessages}>
      <AsyncApplication />
    </ApplicationShell>
  )
}
