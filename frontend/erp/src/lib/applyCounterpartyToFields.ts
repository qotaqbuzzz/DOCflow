import { setFieldValue } from '@/lib/fieldPaths'
import { flattenCounterpartyForParty } from '@/lib/counterpartyProfile'
import { setPartyLegalName, type PartyRole } from '@/lib/applyTenantToContractFields'
import type { Counterparty } from '@/lib/types'

const PARTY_MAPPINGS: Array<[string, keyof ReturnType<typeof flattenCounterpartyForParty>]> = [
  ['bin', 'bin'],
  ['country', 'country'],
  ['signatory_name', 'signatory_name'],
  ['signatory_title', 'signatory_title'],
  ['authority_reference', 'authority_reference'],
  ['address', 'address'],
  ['phone', 'phone'],
  ['bank_name', 'bank_name'],
  ['bank_account', 'bank_account'],
  ['contact_email', 'contact_email'],
]

function applyPartyRoleFromCounterparty(
  fields: Record<string, unknown>,
  role: PartyRole,
  cp: Counterparty,
): Record<string, unknown> {
  const flat = flattenCounterpartyForParty(cp)
  const legalName = flat.legal_name ?? cp.legal_name
  if (!legalName?.trim()) return fields

  let next = setPartyLegalName(fields, role, legalName.trim())
  for (const [suffix, key] of PARTY_MAPPINGS) {
    const value = flat[key]
    if (value) {
      next = setFieldValue(next, `parties[role=${role}].${suffix}`, value)
    }
  }
  if (flat.signatory_name) {
    next = setFieldValue(next, `parties[role=${role}].director_name`, flat.signatory_name)
  }
  return next
}

export function applyCounterpartyToFields(
  fields: Record<string, unknown>,
  fieldPath: string,
  cp: Counterparty,
): Record<string, unknown> {
  const partyMatch = fieldPath.match(/^parties\[role=(\w+)\]\.legal_name$/)
  if (partyMatch) {
    return applyPartyRoleFromCounterparty(fields, partyMatch[1] as PartyRole, cp)
  }

  if (fieldPath === 'seller_bin' && cp.bin) {
    return setFieldValue(fields, 'seller_bin', cp.bin)
  }

  let next = setFieldValue(fields, fieldPath, cp.legal_name)
  if (fieldPath === 'lessor_name' && cp.bin) next = setFieldValue(next, 'lessor_bin', cp.bin)
  if (fieldPath === 'lessee_name' && cp.bin) next = setFieldValue(next, 'lessee_bin', cp.bin)
  return next
}

export const BUYER_COUNTERPARTY_PATH = 'parties[role=buyer].legal_name'

export function applyBuyerCounterparty(
  fields: Record<string, unknown>,
  cp: Counterparty,
): Record<string, unknown> {
  return applyCounterpartyToFields(fields, BUYER_COUNTERPARTY_PATH, cp)
}
