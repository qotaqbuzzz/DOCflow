import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { useUser } from '@/context/UserContext'
import { canManageUsers } from '@/lib/executor'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { EmptyState } from '@/components/ui/EmptyState'
import { Building2 } from 'lucide-react'

export default function OrganizationsAdmin() {
  const { setTenantId } = useTenant()
  const { currentUser } = useUser()
  const queryClient = useQueryClient()
  const [bin, setBin] = useState('')
  const [name, setName] = useState('')
  const [industry, setIndustry] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<{ id: string; name: string } | null>(null)

  const tenants = useQuery({
    queryKey: ['tenants'],
    queryFn: api.getTenants,
    enabled: canManageUsers(currentUser?.role),
  })

  const createOrg = useMutation({
    mutationFn: () =>
      api.createTenant({
        bin: bin.replace(/\D/g, '').slice(0, 12),
        name: name.trim(),
        industry: industry.trim() || undefined,
      }),
    onSuccess: async (tenant) => {
      setBin('')
      setName('')
      setIndustry('')
      setError(null)
      setSuccess({ id: tenant.id, name: tenant.name })
      await queryClient.invalidateQueries({ queryKey: ['tenants'] })
    },
    onError: (err: Error) => {
      setSuccess(null)
      setError(err.message)
    },
  })

  const openRegisteredOrg = async (tenantId: string) => {
    setError(null)
    try {
      setTenantId(tenantId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось открыть организацию')
    }
  }

  const binDigits = bin.replace(/\D/g, '')
  const canSubmit = binDigits.length === 12 && name.trim().length > 0

  if (!canManageUsers(currentUser?.role)) {
    return (
      <EmptyState
        icon={Building2}
        title="Доступ запрещён"
        description="Регистрация организаций доступна только администратору."
      />
    )
  }

  return (
    <div className="space-y-4 p-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Регистрация организации</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-slate-500">
            После регистрации создаётся карточка компании и набор демо-пользователей с ролями.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-500">БИН (12 цифр)</span>
              <Input
                className="w-40 font-mono"
                placeholder="123456789012"
                value={bin}
                onChange={(e) => setBin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                maxLength={12}
              />
              <span className="text-[10px] text-slate-400">{binDigits.length}/12</span>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-500">Наименование</span>
              <Input
                className="w-64"
                placeholder="ТОО «Новая компания»"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-500">Отрасль</span>
              <Input
                className="w-40"
                placeholder="trade"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </label>
            <Button
              size="sm"
              loading={createOrg.isPending}
              disabled={!canSubmit}
              onClick={() => createOrg.mutate()}
            >
              Зарегистрировать
            </Button>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          {success && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              <span>Организация «{success.name}» зарегистрирована.</span>
              <Button size="sm" variant="outline" onClick={() => openRegisteredOrg(success.id)}>
                Открыть
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Зарегистрированные организации</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(tenants.data ?? []).map((tenant) => (
            <div
              key={tenant.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm"
            >
              <div>
                <div className="font-medium">{tenant.name}</div>
                <div className="text-xs text-slate-500">
                  БИН {tenant.bin}
                  {tenant.industry ? ` · ${tenant.industry}` : ''}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => openRegisteredOrg(tenant.id)}>
                Выбрать
              </Button>
            </div>
          ))}
          {!tenants.data?.length && !tenants.isLoading && (
            <p className="text-sm text-slate-500">Организаций пока нет.</p>
          )}
        </CardContent>
      </Card>
    </div>
  )

}
