import { describe, expect, it } from 'vitest'
import { applyCounterpartyToFields } from '@/lib/applyCounterpartyToFields'
import type { Counterparty } from '@/lib/types'

const cp: Counterparty & { legal_address?: string; contact_phone?: string; bank_name?: string; fields_json?: Record<string, unknown> } = {
  id: 'cp-1',
  tenant_id: 't-1',
  legal_name: 'ТОО «Покупатель KZ»',
  bin: '123456789012',
  country: 'Казахстан',
  contact_email: 'buyer@example.kz',
  bank_account: 'KZ123',
  signatory_name: 'Иванов И.И.',
  source_count: 1,
  updated_at: null,
  legal_address: 'г. Алматы, ул. Абая 1',
  contact_phone: '+7 701 000 00 00',
  bank_name: 'Kaspi Bank',
  fields_json: {
    contacts: {
      signatory_title: 'Директор',
      authority_reference: 'Устава',
    },
  },
}

describe('applyCounterpartyToFields', () => {
  it('fills all buyer party fields from counterparty card', () => {
    const out = applyCounterpartyToFields({}, 'parties[role=buyer].legal_name', cp)
    const buyer = (out.parties as Array<Record<string, unknown>>).find((p) => p.role === 'buyer')
    expect(buyer?.legal_name).toBe('ТОО «Покупатель KZ»')
    expect(buyer?.bin).toBe('123456789012')
    expect(buyer?.signatory_name).toBe('Иванов И.И.')
    expect(buyer?.signatory_title).toBe('Директор')
    expect(buyer?.authority_reference).toBe('Устава')
    expect(buyer?.address).toBe('г. Алматы, ул. Абая 1')
    expect(buyer?.phone).toBe('+7 701 000 00 00')
    expect(buyer?.bank_name).toBe('Kaspi Bank')
    expect(buyer?.bank_account).toBe('KZ123')
    expect(out.buyer).toBe('ТОО «Покупатель KZ»')
  })
})
