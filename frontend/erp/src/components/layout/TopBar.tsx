import { useLocation } from 'react-router-dom'
import { useTenant } from '@/context/TenantContext'
import { useUser } from '@/context/UserContext'
import { getRouteMeta } from '@/lib/navigation'
import { Breadcrumbs } from './Breadcrumbs'
import { TenantPicker } from './TenantPicker'
import { Button } from '@/components/ui/Button'
import { LogOut, User as UserIcon } from 'lucide-react'

function isDocumentDetailRoute(pathname: string) {
  return /^\/documents\/[^/]+$/.test(pathname) && pathname !== '/documents/new'
}

export function TopBar() {
  const { pathname } = useLocation()
  const meta = getRouteMeta(pathname)
  const { tenants, tenantId, setTenantId, isLoading: tenantsLoading } = useTenant()
  const { currentUser, isLoading: userLoading, logout, userRoleLabel } = useUser()
  const documentPage = isDocumentDetailRoute(pathname)

  const controls = (
    <>
      <div className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
        <UserIcon className="h-3 w-3 text-slate-400" />
        <span className="max-w-[10rem] truncate">
          {userLoading ? '…' : currentUser ? `${currentUser.full_name} · ${userRoleLabel(currentUser.role)}` : '—'}
        </span>
      </div>
      <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[11px]" onClick={logout}>
        <LogOut className="h-3 w-3" />
        Выйти
      </Button>
      <TenantPicker
        tenants={tenants}
        value={tenantId ?? ''}
        onChange={(id) => setTenantId(id || null)}
        disabled={tenantsLoading}
        loading={tenantsLoading}
      />
    </>
  )

  if (documentPage) {
    return (
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className="flex h-8 items-center justify-end gap-2 px-3">
          {controls}
        </div>
      </header>
    )
  }

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white">
      <div className="flex h-9 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-2">
          {meta.breadcrumbs && (
            <div className="hidden shrink-0 lg:block">
              <Breadcrumbs items={meta.breadcrumbs} />
            </div>
          )}
          <h1 className="truncate text-sm font-semibold text-slate-900">{meta.title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">{controls}</div>
      </div>
    </header>
  )
}
