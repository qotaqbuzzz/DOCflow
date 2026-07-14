import type { Counterparty, CounterpartyDetail } from '@/lib/types'
import { resolveCounterpartySignatory } from '@/lib/counterpartySignatory'

export type CounterpartyLike = Partial<CounterpartyDetail> & {
  fields_json?: Record<string, unknown> | null
}

function profileSection(cp: CounterpartyLike, section: string): Record<string, unknown> {
  const profile = cp.fields_json
  if (!profile || typeof profile !== 'object') return {}
  const block = profile[section]
  return block && typeof block === 'object' ? (block as Record<string, unknown>) : {}
}

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

/** Flatten counterparty card columns + nested profile for party field mapping. */
export function flattenCounterpartyForParty(cp: CounterpartyLike) {
  const contacts = profileSection(cp, 'contacts')
  const address = profileSection(cp, 'address')
  const banking = profileSection(cp, 'banking')
  const tax = profileSection(cp, 'tax_registration')

  return {
    legal_name: str(cp.legal_name),
    bin: str(cp.bin) ?? str(tax.bin),
    country: str(cp.country),
    signatory_name: resolveCounterpartySignatory(cp),
    signatory_title: str(contacts.signatory_title),
    authority_reference: str(contacts.authority_reference),
    address: str(cp.legal_address) ?? str(address.legal_address),
    phone: str(cp.contact_phone) ?? str(contacts.contact_phone),
    bank_name: str(cp.bank_name) ?? str(banking.bank_name),
    bank_account: str(cp.bank_account) ?? str(banking.bank_account),
    contact_email: str(cp.contact_email) ?? str(contacts.contact_email),
    swift: str(cp.swift) ?? str(banking.swift),
    iin: str(cp.iin) ?? str(tax.iin),
  }
}

export async function enrichCounterpartyFromDb(
  cp: Counterparty,
  fetchDetail: (id: string) => Promise<CounterpartyDetail>,
): Promise<CounterpartyDetail> {
  try {
    const detail = await fetchDetail(cp.id)
    const signatory = resolveCounterpartySignatory(detail) ?? detail.signatory_name ?? null
    return { ...cp, ...detail, signatory_name: signatory }
  } catch {
    const signatory = resolveCounterpartySignatory(cp)
    return signatory ? { ...cp, signatory_name: signatory } : { ...cp }
  }
}
