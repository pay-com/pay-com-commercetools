import { useMemo } from 'react'
import { useApplicationContext } from '@commercetools-frontend/application-shell-connectors'
import { useIsAuthorized } from '@commercetools-frontend/permissions'
import { ContentNotification } from '@commercetools-uikit/notifications'
import Spacings from '@commercetools-uikit/spacings'
import { connectorApi } from '../api/connector'
import { forwardTo } from '../api/forward-to'
import { PERMISSIONS } from '../constants'
import { PayComContext, PayComPage } from './sections'

/** The page, wired to the connector named by PAY_COM_SERVICE_URL and to the user's permissions. */
export default function Application() {
  const serviceUrl = useApplicationContext<string, { payComServiceUrl?: string }>(context => context.environment.payComServiceUrl ?? '')
  const canManage = useIsAuthorized({ demandedPermissions: [PERMISSIONS.Manage] })
  const value = useMemo(
    () => ({
      api: connectorApi(forwardTo(serviceUrl)),
      canManage,
      navigate: (url: string) => window.location.assign(url),
      search: window.location.search
    }),
    [serviceUrl, canManage]
  )
  return (
    <Spacings.Inset scale="l">
      {serviceUrl === '' ? (
        <ContentNotification type="error">PAY_COM_SERVICE_URL is not set for this application: set it to the connector's service URL and deploy again.</ContentNotification>
      ) : (
        <PayComContext.Provider value={value}>
          <PayComPage />
        </PayComContext.Provider>
      )}
    </Spacings.Inset>
  )
}
