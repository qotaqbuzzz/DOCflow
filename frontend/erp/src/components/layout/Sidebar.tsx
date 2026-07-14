import { cn } from '@/lib/utils'
import { buildCreateContractUrl, navGroups } from '@/lib/navigation'
import { useTenant } from '@/context/TenantContext'
import { Scale, Plus, Upload, Users, Building2 } from 'lucide-react'
import { Link, NavLink, useLocation, useSearchParams } from 'react-router-dom'
import { useUser } from '@/context/UserContext'
import { canManageUsers } from '@/lib/executor'

export function Sidebar() {
  const { tenant } = useTenant()
  const { currentUser } = useUser()
  const { pathname } = useLocation()
  const [searchParams] = useSearchParams()

  const createUrl = buildCreateContractUrl({ step: 'method' })
  const uploadUrl = buildCreateContractUrl({ step: 'method', mode: 'upload' })
  const step = searchParams.get('step')
  const mode = searchParams.get('mode')
  const onCreatePage = pathname === '/contracts/new'
  const isWizardActive = onCreatePage && (step !== 'upload' && mode !== 'upload' && step !== 'text' && mode !== 'text')
  const isUploadActive = onCreatePage && (step === 'method' || step === 'type' || step === 'upload') && mode === 'upload'

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-slate-300">
      <div className="flex h-9 items-center gap-2 border-b border-sidebar-border px-4">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-600">
          <Scale className="h-3 w-3 text-white" />
        </div>
        <div>
          <p className="text-xs font-semibold leading-tight tracking-tight text-white">Договоры</p>
          <p className="text-[9px] font-medium uppercase tracking-wider text-slate-500">Document workflow</p>
        </div>
      </div>

      <div className="border-b border-sidebar-border px-3 py-4">
        <Link
          to={createUrl}
          className={cn(
            'flex cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors duration-200',
            isWizardActive ? 'bg-blue-500 text-white ring-2 ring-blue-400/60' : 'bg-blue-600 text-white hover:bg-blue-500',
          )}
        >
          <Plus className="h-4 w-4 shrink-0" />
          Создать договор
        </Link>
        <Link
          to={uploadUrl}
          className={cn(
            'mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-200',
            isUploadActive ? 'bg-sidebar-active text-white' : 'text-slate-400 hover:bg-sidebar-hover hover:text-slate-100',
          )}
        >
          <Upload className="h-4 w-4 shrink-0 opacity-80" />
          Загрузить договор
        </Link>
      </div>

      <nav className="erp-scroll flex-1 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.label} className="mb-5">
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{group.label}</p>
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cn(
                      'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-200',
                      isActive ? 'bg-sidebar-active text-white' : 'text-slate-400 hover:bg-sidebar-hover hover:text-slate-100',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0 opacity-80" />
                  <span className="flex-1">{label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
        {canManageUsers(currentUser?.role) && (
          <div className="mb-5">
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Администрирование</p>
            <div className="space-y-0.5">
              <NavLink
                to="/admin/organizations"
                className={({ isActive }) =>
                  cn(
                    'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-200',
                    isActive ? 'bg-sidebar-active text-white' : 'text-slate-400 hover:bg-sidebar-hover hover:text-slate-100',
                  )
                }
              >
                <Building2 className="h-4 w-4 shrink-0 opacity-80" />
                <span className="flex-1">Организации</span>
              </NavLink>
              <NavLink
                to="/admin/users"
                className={({ isActive }) =>
                  cn(
                    'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-200',
                    isActive ? 'bg-sidebar-active text-white' : 'text-slate-400 hover:bg-sidebar-hover hover:text-slate-100',
                  )
                }
              >
                <Users className="h-4 w-4 shrink-0 opacity-80" />
                <span className="flex-1">Доступ</span>
              </NavLink>
            </div>
          </div>
        )}
      </nav>

      <div className="border-t border-sidebar-border px-5 py-4">
        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">Организация</p>
        <p className="mt-1 truncate text-xs text-slate-400">{tenant?.name ?? 'Tenant не выбран'}</p>
      </div>
    </aside>
  )
}
