import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Badge } from '@/components/ui/Badge'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import type { Counterparty, CounterpartyCreatePayload } from '@/lib/types'
import {
  COUNTRY_OPTIONS,
  ENTITY_TYPE_OPTIONS,
  normalizeEntityTypeValue,
  normalizeSelectValue,
} from '@/lib/fieldSelectOptions'

interface CreateCounterpartyFormProps {
  onSuccess?: (id: string, legalName: string, counterparty?: Counterparty) => void
  onClose?: () => void
  defaultLegalName?: string
  /** Skip success screen — for inline create from combobox */
  embedded?: boolean
  /** Edit existing counterparty */
  counterpartyId?: string
  initialValues?: CounterpartyCreatePayload
}

const emptyForm = (): CounterpartyCreatePayload => ({
  legal_name: '',
  bin: '',
  country: '',
  entity_type: '',
  signatory_name: '',
  contact_email: '',
  contact_phone: '',
  legal_address: '',
  bank_account: '',
  bank_name: '',
})

function buildPayload(form: CounterpartyCreatePayload): CounterpartyCreatePayload {
  const payload: CounterpartyCreatePayload = {
    legal_name: form.legal_name.trim(),
  }
  const bin = form.bin?.trim()
  if (bin) {
    if (!/^\d{12}$/.test(bin)) {
      throw new ApiError('БИН должен содержать ровно 12 цифр', 400)
    }
    payload.bin = bin
  }
  if (form.country?.trim()) payload.country = form.country.trim()
  if (form.entity_type) payload.entity_type = form.entity_type
  if (form.contact_email?.trim()) payload.contact_email = form.contact_email.trim()
  if (form.contact_phone?.trim()) payload.contact_phone = form.contact_phone.trim()
  if (form.legal_address?.trim()) payload.legal_address = form.legal_address.trim()
  if (form.bank_account?.trim()) payload.bank_account = form.bank_account.trim()
  if (form.bank_name?.trim()) payload.bank_name = form.bank_name.trim()
  if (form.signatory_name?.trim()) payload.signatory_name = form.signatory_name.trim()
  return payload
}

export function CreateCounterpartyForm({
  onSuccess,
  onClose,
  defaultLegalName,
  embedded = false,
  counterpartyId,
  initialValues,
}: CreateCounterpartyFormProps) {
  const isEdit = Boolean(counterpartyId)
  const { tenantId, tenant } = useTenant()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<CounterpartyCreatePayload>(() => {
    const base = { ...emptyForm(), ...initialValues }
    return {
      ...base,
      legal_name: initialValues?.legal_name ?? defaultLegalName?.trim() ?? '',
      country: normalizeSelectValue(base.country, COUNTRY_OPTIONS),
      entity_type: normalizeEntityTypeValue(base.entity_type),
    }
  })
  const [createdId, setCreatedId] = useState<string | null>(null)

  useEffect(() => {
    if (initialValues) {
      const base = { ...emptyForm(), ...initialValues }
      setForm({
        ...base,
        country: normalizeSelectValue(base.country, COUNTRY_OPTIONS),
        entity_type: normalizeEntityTypeValue(base.entity_type),
      })
    } else if (defaultLegalName?.trim()) {
      setForm((prev) => ({ ...prev, legal_name: defaultLegalName.trim() }))
    }
  }, [initialValues, defaultLegalName])

  const mutation = useMutation({
    mutationFn: async () => {
      if (!form.legal_name.trim()) throw new ApiError('Укажите наименование', 400)
      const payload = buildPayload(form)
      if (isEdit && counterpartyId) {
        return api.updateCounterparty(counterpartyId, payload)
      }
      if (!tenantId) throw new ApiError('Сначала выберите организацию', 400)
      return api.createCounterparty(tenantId, payload)
    },
    onSuccess: (response) => {
      const legalName = response.legal_name ?? form.legal_name
      const counterparty: Counterparty = {
        id: response.id,
        tenant_id: response.tenant_id,
        legal_name: legalName,
        bin: response.bin ?? form.bin?.trim() ?? null,
        country: response.country ?? form.country?.trim() ?? null,
        contact_email: response.contact_email ?? form.contact_email?.trim() ?? null,
        bank_account: form.bank_account?.trim() ?? null,
        signatory_name: form.signatory_name?.trim() || null,
        source_count: 0,
        updated_at: null,
      }
      queryClient.invalidateQueries({ queryKey: ['counterparties'] })
      queryClient.invalidateQueries({ queryKey: ['counterparty-suggest'] })
      queryClient.invalidateQueries({ queryKey: ['counterparty', counterpartyId ?? response.id] })
      queryClient.invalidateQueries({ queryKey: ['summary'] })
      if (embedded || isEdit) {
        onSuccess?.(response.id, legalName, counterparty)
        return
      }
      setCreatedId(response.id)
      onSuccess?.(response.id, legalName, counterparty)
    },
  })

  const update = (key: keyof CounterpartyCreatePayload, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  if (createdId && !isEdit) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-4">
          <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
          <div>
            <p className="font-semibold text-slate-900">Контрагент создан</p>
            <p className="text-sm text-slate-600">{form.legal_name}</p>
            <p className="mt-1 font-mono text-xs text-slate-500">{createdId}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onClose}>Готово</Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setCreatedId(null)
              setForm(emptyForm())
            }}
          >
            Создать ещё
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {!isEdit && !tenantId && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle className="h-5 w-5 shrink-0" />
          Выберите организацию в верхней панели перед созданием контрагента.
        </div>
      )}

      {!isEdit && tenant && (
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <span>Создание для</span>
          <Badge>{tenant.name}</Badge>
        </div>
      )}

      <Input
        label="Наименование"
        required
        value={form.legal_name}
        onChange={(e) => update('legal_name', e.target.value)}
        placeholder="ТОО «Пример Казахстан»"
      />
      <Input
        label="ФИО руководителя"
        value={form.signatory_name ?? ''}
        onChange={(e) => update('signatory_name', e.target.value)}
        placeholder="Иванов Иван Иванович"
      />
      <Input
        label="BIN"
        value={form.bin ?? ''}
        onChange={(e) => update('bin', e.target.value)}
        placeholder="12 цифр"
        maxLength={12}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Организационно-правовая форма"
          value={form.entity_type ?? ''}
          onChange={(e) => update('entity_type', e.target.value)}
          placeholder="Выберите тип"
          options={ENTITY_TYPE_OPTIONS}
        />
        <Select
          label="Страна"
          value={form.country ?? ''}
          onChange={(e) => update('country', e.target.value)}
          placeholder="Выберите страну"
          options={COUNTRY_OPTIONS}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Эл. почта"
          type="email"
          value={form.contact_email ?? ''}
          onChange={(e) => update('contact_email', e.target.value)}
          placeholder="info@example.kz"
        />
        <Input
          label="Телефон"
          value={form.contact_phone ?? ''}
          onChange={(e) => update('contact_phone', e.target.value)}
          placeholder="+7 700 123 4567"
        />
      </div>
      <Input
        label="Юридический адрес"
        value={form.legal_address ?? ''}
        onChange={(e) => update('legal_address', e.target.value)}
        placeholder="Город, улица, дом"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Расчётный счёт"
          value={form.bank_account ?? ''}
          onChange={(e) => update('bank_account', e.target.value)}
          placeholder="IBAN"
        />
        <Input
          label="Банк"
          value={form.bank_name ?? ''}
          onChange={(e) => update('bank_name', e.target.value)}
          placeholder="Наименование банка"
        />
      </div>

      {mutation.isError && (
        <p className="text-sm text-red-600">
          {mutation.error instanceof Error ? mutation.error.message : `Не удалось ${isEdit ? 'сохранить' : 'создать'} контрагента`}
        </p>
      )}

      <div className="flex gap-2 pt-2">
        <Button
          onClick={() => mutation.mutate()}
          loading={mutation.isPending}
          disabled={(!isEdit && !tenantId) || !form.legal_name.trim()}
        >
          {isEdit ? 'Сохранить' : 'Создать контрагента'}
        </Button>
        <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
          Отмена
        </Button>
      </div>
    </div>
  )
}
