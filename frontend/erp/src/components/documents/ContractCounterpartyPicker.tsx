import { CounterpartyCombobox } from '@/components/counterparties/CounterpartyCombobox'
import { applyBuyerCounterparty, BUYER_COUNTERPARTY_PATH } from '@/lib/applyCounterpartyToFields'
import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import type { Counterparty } from '@/lib/types'

interface ContractCounterpartyPickerProps {
  fields: Record<string, unknown>
  onChange: (fields: Record<string, unknown>) => void
  compact?: boolean
  readOnly?: boolean
}

export function ContractCounterpartyPicker({
  fields,
  onChange,
  compact = false,
  readOnly = false,
}: ContractCounterpartyPickerProps) {
  const buyerName = String(getFieldValue(fields, BUYER_COUNTERPARTY_PATH) ?? '')

  const handleSelect = (cp: Counterparty) => {
    onChange(applyBuyerCounterparty(fields, cp))
  }

  return (
    <div className={compact ? 'shrink-0 space-y-1.5' : 'space-y-2'}>
      <label className={compact ? 'text-xs font-medium text-slate-700' : 'text-sm font-medium text-slate-900'}>
        Контрагент
      </label>
      <CounterpartyCombobox
        value={buyerName}
        onChange={(value) => onChange(setFieldValue(fields, BUYER_COUNTERPARTY_PATH, value))}
        onSelectCounterparty={handleSelect}
        placeholder="Выберите или найдите контрагента…"
        variant={compact ? 'underline' : 'default'}
        readOnly={readOnly}
      />
      <p className={compact ? 'text-[11px] text-slate-500' : 'text-xs text-slate-500'}>
        Поиск по названию или БИН. Можно создать нового контрагента из списка.
      </p>
    </div>
  )
}
