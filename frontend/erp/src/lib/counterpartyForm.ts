import { resolveCounterpartySignatory } from '@/lib/counterpartySignatory'
import { COUNTRY_OPTIONS, ENTITY_TYPE_OPTIONS, normalizeEntityTypeValue, normalizeSelectValue } from '@/lib/fieldSelectOptions'
import type { CounterpartyCreatePayload, CounterpartyDetail } from '@/lib/types'

export function counterpartyDetailToForm(detail: CounterpartyDetail): CounterpartyCreatePayload {
  return {
    legal_name: detail.legal_name ?? '',
    bin: detail.bin ?? '',
    country: normalizeSelectValue(detail.country, COUNTRY_OPTIONS),
    entity_type: normalizeEntityTypeValue(detail.entity_type),
    signatory_name: resolveCounterpartySignatory(detail) ?? '',
    contact_email: detail.contact_email ?? '',
    contact_phone: detail.contact_phone ?? '',
    legal_address: detail.legal_address ?? '',
    bank_account: detail.bank_account ?? '',
    bank_name: detail.bank_name ?? '',
  }
}
