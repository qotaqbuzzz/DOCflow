import { Outlet } from 'react-router-dom'
import { TenantProvider } from '@/context/TenantContext'
import { UserProvider } from '@/context/UserContext'
import { DocumentPreviewProvider } from '@/context/DocumentPreviewContext'

export function AuthLayout() {
  return (
    <TenantProvider>
      <UserProvider>
        <DocumentPreviewProvider>
          <Outlet />
        </DocumentPreviewProvider>
      </UserProvider>
    </TenantProvider>
  )
}
