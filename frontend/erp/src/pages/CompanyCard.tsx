import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { useUser } from '@/context/UserContext'
import { canEditCompanyProfile } from '@/lib/executor'
import type { CompanyProfile } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { COUNTRY_OPTIONS, ENTITY_TYPE_OPTIONS } from '@/lib/fieldSelectOptions'
import { EmptyState } from '@/components/ui/EmptyState'
import { Building2, Pencil } from 'lucide-react'

function Field({
  label,
  value,
  editing,
  onChange,
  readOnly,
  selectOptions,
}: {
  label: string
  value: string | null | undefined
  editing: boolean
  onChange?: (v: string) => void
  readOnly?: boolean
  selectOptions?: { value: string; label: string }[]
}) {
  const display = selectOptions?.length
    ? (selectOptions.find((o) => o.value === value)?.label ?? value)
    : value
  if (editing && !readOnly) {
    return (
      <label className="block space-y-1">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        {selectOptions?.length ? (
          <Select
            value={value ?? ''}
            onChange={(e) => onChange?.(e.target.value)}
            placeholder={`Выберите ${label.toLowerCase()}`}
            options={selectOptions}
          />
        ) : (
          <Input value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} />
        )}
      </label>
    )
  }
  return (
    <div>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="text-sm text-slate-900">{display?.trim() || '—'}</p>
    </div>
  )
}

function profileFromResponse(data: { profile: CompanyProfile; bin: string }): CompanyProfile {
  return { ...data.profile, bin: data.bin }
}

export default function CompanyCard() {
  const { tenantId } = useTenant()
  const { currentUser } = useUser()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<CompanyProfile | null>(null)

  const editable = canEditCompanyProfile(currentUser?.role)

  const company = useQuery({
    queryKey: ['company-profile', tenantId, currentUser?.id],
    queryFn: () => api.getCompanyProfile(tenantId!),
    enabled: !!tenantId,
  })

  useEffect(() => {
    setForm(null)
    setEditing(false)
  }, [tenantId])

  useEffect(() => {
    if (company.data) {
      setForm(profileFromResponse(company.data))
      setEditing(false)
    }
  }, [company.data])

  const save = useMutation({
    mutationFn: () => {
      if (!tenantId || !form) throw new Error('Нет данных')
      const { bin: _bin, ...payload } = form
      return api.updateCompanyProfile(tenantId, payload)
    },
    onSuccess: () => {
      setEditing(false)
      queryClient.invalidateQueries({ queryKey: ['company-profile'] })
      queryClient.invalidateQueries({ queryKey: ['tenants'] })
    },
  })

  const setField = (key: keyof CompanyProfile, value: string) => {
    setForm((prev) => (prev ? { ...prev, [key]: value || null } : prev))
  }

  if (!tenantId) {
    return (
      <EmptyState
        icon={Building2}
        title="Выберите организацию"
        description="Сначала выберите организацию в верхней панели."
      />
    )
  }

  if (company.isLoading || !form) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
        Загрузка…
      </div>
    )
  }

  if (company.isError) {
    return (
      <EmptyState
        icon={Building2}
        title="Карточка недоступна"
        description="Не удалось загрузить данные организации."
      />
    )
  }

  const title = form.legal_name || company.data?.tenant_name || 'Наша компания'

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-500">
            БИН {company.data?.bin ?? '—'}
            {form.entity_type ? ` · ${form.entity_type}` : ''}
          </p>
        </div>
        {editable && !editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" />
            Редактировать
          </Button>
        )}
        {editable && editing && (
          <div className="flex gap-2">
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>
              Сохранить
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (company.data) setForm(profileFromResponse(company.data))
                setEditing(false)
              }}
            >
              Отмена
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Основные данные</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Полное наименование" value={form.legal_name} editing={editing} onChange={(v) => setField('legal_name', v)} />
          <Field label="Краткое наименование" value={form.short_name} editing={editing} onChange={(v) => setField('short_name', v)} />
          <Field label="БИН" value={company.data?.bin} editing={editing} readOnly />
          <Field label="ИИН" value={form.iin} editing={editing} onChange={(v) => setField('iin', v)} />
          <Field label="КБе" value={form.kbe} editing={editing} onChange={(v) => setField('kbe', v)} />
          <Field label="Форма" value={form.entity_type} editing={editing} onChange={(v) => setField('entity_type', v)} selectOptions={ENTITY_TYPE_OPTIONS} />
          <Field label="Отрасль" value={form.industry} editing={editing} onChange={(v) => setField('industry', v)} />
          <Field label="Страна" value={form.country} editing={editing} onChange={(v) => setField('country', v)} selectOptions={COUNTRY_OPTIONS} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Адреса и контакты</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Юридический адрес" value={form.legal_address} editing={editing} onChange={(v) => setField('legal_address', v)} />
          <Field label="Фактический адрес" value={form.actual_address} editing={editing} onChange={(v) => setField('actual_address', v)} />
          <Field label="Email" value={form.contact_email} editing={editing} onChange={(v) => setField('contact_email', v)} />
          <Field label="Телефон" value={form.contact_phone} editing={editing} onChange={(v) => setField('contact_phone', v)} />
          <Field label="Сайт" value={form.website} editing={editing} onChange={(v) => setField('website', v)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Руководство</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Директор" value={form.director_name} editing={editing} onChange={(v) => setField('director_name', v)} />
          <Field label="Действует на основании" value={form.director_basis} editing={editing} onChange={(v) => setField('director_basis', v)} />
          <Field label="Главный бухгалтер" value={form.accountant_name} editing={editing} onChange={(v) => setField('accountant_name', v)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Банковские реквизиты</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Банк" value={form.bank_name} editing={editing} onChange={(v) => setField('bank_name', v)} />
          <Field label="ИИК / счёт" value={form.bank_account} editing={editing} onChange={(v) => setField('bank_account', v)} />
          <Field label="БИК" value={form.bic} editing={editing} onChange={(v) => setField('bic', v)} />
          <Field label="SWIFT" value={form.swift} editing={editing} onChange={(v) => setField('swift', v)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Примечания</CardTitle>
        </CardHeader>
        <CardContent>
          {editing ? (
            <textarea
              className="min-h-24 w-full rounded-md border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              value={form.notes ?? ''}
              onChange={(e) => setField('notes', e.target.value)}
            />
          ) : (
            <p className="text-sm text-slate-900 whitespace-pre-wrap">{form.notes?.trim() || '—'}</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
