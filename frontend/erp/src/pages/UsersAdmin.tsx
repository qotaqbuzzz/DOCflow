import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useUser } from '@/context/UserContext'
import { UserAccessEditor } from '@/components/admin/UserAccessEditor'
import { ASSIGNABLE_ROLES, canManageUsers, userRoleLabel } from '@/lib/executor'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { EmptyState } from '@/components/ui/EmptyState'
import { Badge } from '@/components/ui/Badge'
import type { AdminUser } from '@/lib/types'
import { Search, Shield, Users } from 'lucide-react'

export default function UsersAdmin() {
  const { currentUser } = useUser()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [filterTenantId, setFilterTenantId] = useState('')
  const [filterRole, setFilterRole] = useState('')
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [newTenantId, setNewTenantId] = useState('')
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newRole, setNewRole] = useState('manager')

  const tenants = useQuery({
    queryKey: ['tenants'],
    queryFn: api.getTenants,
    enabled: canManageUsers(currentUser?.role),
  })

  const createUser = useMutation({
    mutationFn: () =>
      api.createTenantUser(newTenantId, {
        full_name: newName.trim(),
        email: newEmail.trim() || undefined,
        role: newRole,
      }),
    onSuccess: () => {
      setNewName('')
      setNewEmail('')
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      queryClient.invalidateQueries({ queryKey: ['users'] })
      queryClient.invalidateQueries({ queryKey: ['tenants'] })
    },
  })

  const users = useQuery({
    queryKey: ['admin-users', search, filterTenantId, filterRole, currentUser?.id],
    queryFn: () =>
      api.getAdminUsers({
        search: search.trim() || undefined,
        tenant_id: filterTenantId || undefined,
        role: filterRole || undefined,
      }),
    enabled: canManageUsers(currentUser?.role),
  })

  const roleOptions = useMemo(
    () => ASSIGNABLE_ROLES.map((role) => ({ value: role, label: userRoleLabel(role) })),
    [],
  )

  const tenantFilterOptions = useMemo(
    () => [
      { value: '', label: 'Все компании' },
      ...(tenants.data ?? []).map((t) => ({ value: t.id, label: t.name })),
    ],
    [tenants.data],
  )

  useEffect(() => {
    if (!newTenantId && tenants.data?.length) {
      setNewTenantId(tenants.data[0].id)
    }
  }, [newTenantId, tenants.data])

  if (!canManageUsers(currentUser?.role)) {
    return (
      <EmptyState
        icon={Users}
        title="Доступ запрещён"
        description="Управление доступом доступно только администратору."
      />
    )
  }

  return (
    <div className="space-y-4 p-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Новый пользователь</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2">
          <Select
            className="w-52"
            value={newTenantId}
            onChange={(e) => setNewTenantId(e.target.value)}
            placeholder="Компания"
            options={(tenants.data ?? []).map((t) => ({ value: t.id, label: t.name }))}
          />
          <Input className="w-44" placeholder="ФИО" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Input className="w-44" placeholder="Email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          <Select className="w-40" value={newRole} onChange={(e) => setNewRole(e.target.value)} options={roleOptions} />
          <Button
            size="sm"
            loading={createUser.isPending}
            disabled={!newTenantId || !newName.trim()}
            onClick={() => createUser.mutate()}
          >
            Добавить
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Управление доступом пользователей</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2">
          <label className="relative min-w-[12rem] flex-1 space-y-1">
            <span className="text-xs font-medium text-slate-500">Поиск</span>
            <Search className="pointer-events-none absolute left-2.5 top-[1.85rem] h-4 w-4 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Имя, email, компания, БИН…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-500">Компания</span>
            <Select
              className="w-52"
              value={filterTenantId}
              onChange={(e) => setFilterTenantId(e.target.value)}
              options={tenantFilterOptions}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-500">Роль</span>
            <Select
              className="w-44"
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              options={[{ value: '', label: 'Все роли' }, ...roleOptions]}
            />
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Пользователи ({users.data?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {users.isLoading && <p className="text-sm text-slate-500">Загрузка…</p>}
          {(users.data ?? []).map((user) => (
            <div
              key={user.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-slate-200 px-3 py-2.5 text-sm"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900">{user.full_name}</span>
                  <Badge className="bg-blue-100 text-blue-800">{userRoleLabel(user.role)}</Badge>
                  {!user.is_active && <Badge className="bg-slate-200 text-slate-600">отключён</Badge>}
                </div>
                <p className="text-xs text-slate-500">
                  {user.email || '—'}
                  {user.tenant_names.length > 0
                    ? ` · ${user.tenant_names.join(', ')}`
                    : user.tenant_name
                      ? ` · ${user.tenant_name}`
                      : ''}
                </p>
                <p className="text-xs text-slate-600">{user.access_summary}</p>
                {user.tenant_names.length > 1 && (
                  <p className="text-[10px] text-slate-500">
                    Компании: {user.tenant_names.join(', ')}
                  </p>
                )}
              </div>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditingUser(user)}>
                <Shield className="h-3.5 w-3.5" />
                Настроить доступ
              </Button>
            </div>
          ))}
          {!users.isLoading && !users.data?.length && (
            <p className="text-sm text-slate-500">Пользователи не найдены</p>
          )}
        </CardContent>
      </Card>

      <UserAccessEditor user={editingUser} onClose={() => setEditingUser(null)} />
    </div>
  )
}
