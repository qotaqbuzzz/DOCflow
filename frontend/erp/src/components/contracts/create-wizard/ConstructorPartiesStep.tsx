import { useEffect } from 'react'
import { CounterpartyCombobox } from '@/components/counterparties/CounterpartyCombobox'
import { applyBuyerCounterparty, applyCounterpartyToFields, BUYER_COUNTERPARTY_PATH } from '@/lib/applyCounterpartyToFields'
import { applyTenantAsSeller, setPartyLegalName } from '@/lib/applyTenantToContractFields'
import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import { useOurCompany } from '@/hooks/useOurCompany'
import type { Counterparty } from '@/lib/types'

const SELLER_PATH = 'parties[role=seller].legal_name'

interface ConstructorPartiesStepProps {
  fields: Record<string, unknown>
  onChange: (fields: Record<string, unknown>) => void
}

export function ConstructorPartiesStep({ fields, onChange }: ConstructorPartiesStepProps) {
  const { tenant, profile: companyProfile } = useOurCompany()
  const sellerName = String(getFieldValue(fields, SELLER_PATH) ?? '')
  const buyerName = String(getFieldValue(fields, BUYER_COUNTERPARTY_PATH) ?? '')

  useEffect(() => {
    const next = applyTenantAsSeller(fields, tenant, companyProfile)
    if (JSON.stringify(next) !== JSON.stringify(fields)) onChange(next)
  }, [tenant]) // eslint-disable-line react-hooks/exhaustive-deps

  const update = (next: Record<string, unknown>) => onChange(next)

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Стороны договора</h2>
        <p className="mt-1 text-sm text-slate-600">
          Укажите продавца и покупателя. Продавец по умолчанию — ваша организация.
        </p>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-900">Продавец</label>
        <CounterpartyCombobox
          value={sellerName}
          onChange={(value) => update(setPartyLegalName(fields, 'seller', value))}
          onSelectCounterparty={(cp: Counterparty) =>
            update(applyCounterpartyToFields(fields, SELLER_PATH, cp))
          }
          placeholder="Наименование продавца"
        />
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-900">Покупатель</label>
        <CounterpartyCombobox
          value={buyerName}
          onChange={(value) => update(setFieldValue(fields, BUYER_COUNTERPARTY_PATH, value))}
          onSelectCounterparty={(cp: Counterparty) => update(applyBuyerCounterparty(fields, cp))}
          placeholder="Наименование покупателя"
        />
      </div>
    </div>
  )
}
