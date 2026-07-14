import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { ASSIGNABLE_ROLES, roleAccessDescription, userRoleLabel } from '@/lib/executor'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SlideOver } from '@/components/ui/SlideOver'
import type { AdminUser } from '@/lib/types'
import { Building2, Search } from 'lucide-react'

interface UserAccessEditorProps {
  user: AdminUser | null
  onClose: () => void
}

export function UserAccessEditor({ user, onClose }: UserAccessEditorProps) {
  const queryClient = useQueryClient()
  const [role, setRole] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [tenantIds, setTenantIds] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null)

  const tenants = useQuery({
    queryKey: ['tenants'],
    queryFn: api.getTenants,
    enabled: !!user,
    staleTime: 30_000,
  })

  const homeTenantId = tenantIds[0] ?? null

  useEffect(() => {
    if (!user) return
    setRole(user.role)
    setIsActive(user.is_active)
    setSearch('')
    setError(null)
    let cancelled = false
    ;(async () => {
      try {
        const access = await api.getUserTenantAccess(user.id)
        if (!cancelled) setTenantIds(access.tenant_ids)
      } catch {
        if (!cancelled) setTenantIds(user.tenant_ids ?? [user.tenant_id])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user])

  const filteredTenants = useMemo(() => {
    const list = tenants.data ?? []
    const q = search.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.bin.includes(q) ||
        (t.industry?.toLowerCase().includes(q) ?? false),
    )
  }, [tenants.data, search])

  const setPassword = useMutation({
    mutationFn: async () => {
      if (!user || newPassword.trim().length < 6) {
        throw new Error('Пароль должен быть не короче 6 символов')
      }
      await api.setUserPassword(user.id, newPassword.trim())
    },
    onSuccess: () => {
      setPasswordMsg('Пароль обновлён')
      setNewPassword('')
    },
    onError: (err: Error) => setPasswordMsg(err.message),
  })

  const save = useMutation({
    mutationFn: async () => {
      if (!user) return
      await api.updateUserAdmin(user.id, {
        role,
        is_active: isActive,
        tenant_ids: tenantIds,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      queryClient.invalidateQueries({ queryKey: ['users'] })
      queryClient.invalidateQueries({ queryKey: ['tenants'] })
      queryClient.invalidateQueries({ queryKey: ['company-profile'] })
      onClose()
    },
    onError: (err: Error) => setError(err.message),
  })

  const roleOptions = ASSIGNABLE_ROLES.map((r) => ({ value: r, label: userRoleLabel(r) }))

  const toggleTenant = (tenantId: string, checked: boolean) => {
    setTenantIds((prev) => {
      if (checked) {
        if (prev.includes(tenantId)) return prev
        return [...prev, tenantId]
      }
      const next = prev.filter((id) => id !== tenantId)
      return next
    })
  }

  const setHomeTenant = (tenantId: string) => {
    setTenantIds((prev) => {
      if (!prev.includes(tenantId)) return prev
      return [tenantId, ...prev.filter((id) => id !== tenantId)]
    })
  }

  return (
    <SlideOver
      open={!!user}
      onClose={onClose}
      title={user ? `Доступ: ${user.full_name}` : 'Доступ'}
      width="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button
            size="sm"
            loading={save.isPending}
            disabled={tenantIds.length === 0}
            onClick={() => save.mutate()}
          >
            Сохранить доступ
          </Button>
        </div>
      }
    >
      {user && (
        <div className="space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500">Роль</label>
            <Select value={role} onChange={(e) => setRole(e.target.value)} options={roleOptions} />
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {roleAccessDescription(role)}
            </p>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Учётная запись активна</span>
          </label>

          <div className="space-y-2 rounded-md border border-slate-200 p-3">
            <label className="text-xs font-medium text-slate-500">Новый пароль</label>
            <div className="flex gap-2">
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Минимум 6 символов"
              />
              <Button
                size="sm"
                variant="outline"
                loading={setPassword.isPending}
                disabled={newPassword.trim().length < 6}
                onClick={() => setPassword.mutate()}
              >
                Задать
              </Button>
            </div>
            {passwordMsg && <p className="text-xs text-slate-600">{passwordMsg}</p>}
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-500">Доступ к компаниям холдинга</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Поиск по названию или БИН…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <ul className="max-h-64 space-y-0.5 overflow-y-auto rounded-md border border-slate-200">
              {tenants.isLoading && <li className="px-3 py-2 text-xs text-slate-500">Загрузка…</li>}
              {!tenants.isLoading && filteredTenants.length === 0 && (
                <li className="px-3 py-2 text-xs text-slate-500">Организации не найдены</li>
              )}
              {filteredTenants.map((tenant) => {
                const checked = tenantIds.includes(tenant.id)
                const isHome = tenant.id === homeTenantId
                return (
                  <li key={tenant.id}>
                    <div className="flex items-start gap-2 px-3 py-2 text-sm hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={checked}
                        onChange={(e) => toggleTenant(tenant.id, e.target.checked)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 font-medium text-slate-900">
                          <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          <span className="truncate">{tenant.name}</span>
                          {isHome && checked && (
                            <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                              основная
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-slate-500">БИН {tenant.bin}</span>
                      </span>
                      {checked && !isHome && (
                        <button
                          type="button"
                          className="shrink-0 text-[10px] text-blue-600 hover:underline"
                          onClick={() => setHomeTenant(tenant.id)}
                        >
                          Сделать основной
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="text-[10px] text-slate-500">
              Выбрано компаний: {tenantIds.length}. Основная компания — первая в списке доступа.
            </p>
            {tenantIds.length === 0 && (
              <p className="text-[10px] text-amber-700">Нужна хотя бы одна компания.</p>
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      )}
    </SlideOver>
  )
}
