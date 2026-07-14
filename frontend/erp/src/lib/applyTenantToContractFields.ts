import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import type { CompanyProfile, Tenant } from '@/lib/types'

type TenantParty = Pick<Tenant, 'name' | 'bin'>
type CompanyParty = Pick<CompanyProfile, 'legal_name' | 'bin'>

export type PartyRole = 'seller' | 'buyer'

const SELLER_BIN_PATH = 'parties[role=seller].bin'
const SELLER_LEGAL_NAME_PATH = 'parties[role=seller].legal_name'

const PARTY_LEGAL_NAME_RE = /^parties\[role=(seller|buyer)\]\.legal_name$/

const PLACEHOLDER_SELLER_RE = /\b(демо|demo)\b/i

export function partyRoleFromLegalNamePath(path: string): PartyRole | null {
  const match = path.match(PARTY_LEGAL_NAME_RE)
  return match ? (match[1] as PartyRole) : null
}

/** Keep party legal_name, name, and legacy flat keys in sync. */
export function setPartyLegalName(
  fields: Record<string, unknown>,
  role: PartyRole,
  value: string,
): Record<string, unknown> {
  let next = setFieldValue(fields, `parties[role=${role}].legal_name`, value)
  next = setFieldValue(next, `parties[role=${role}].name`, value)
  next = setFieldValue(next, `parties[role=${role}].role`, role)
  if (role === 'seller') {
    next = setFieldValue(next, 'seller', value)
  } else {
    next = setFieldValue(next, 'buyer', value)
  }
  return next
}

export function isPlaceholderSellerName(name: string | null | undefined): boolean {
  const trimmed = (name ?? '').trim()
  if (!trimmed) return true
  return PLACEHOLDER_SELLER_RE.test(trimmed)
}

export function currentSellerName(fields: Record<string, unknown>): string | null {
  const fromPath = getFieldValue(fields, SELLER_LEGAL_NAME_PATH)
  if (typeof fromPath === 'string' && fromPath.trim()) return fromPath.trim()
  const parties = fields.parties
  if (Array.isArray(parties)) {
    for (const item of parties) {
      if (!item || typeof item !== 'object') continue
      const party = item as Record<string, unknown>
      if (party.role !== 'seller') continue
      const legal = party.legal_name ?? party.name
      if (typeof legal === 'string' && legal.trim()) return legal.trim()
    }
  }
  if (typeof fields.seller === 'string' && fields.seller.trim()) return fields.seller.trim()
  return null
}

function sellerPartyInitialized(fields: Record<string, unknown>): boolean {
  const current = currentSellerName(fields)
  return Boolean(current && !isPlaceholderSellerName(current))
}

/** Pre-fill «наша сторона» (seller) from company card / tenant when empty or demo placeholder. */
export function applyTenantAsSeller(
  fields: Record<string, unknown>,
  tenant: TenantParty | null | undefined,
  company?: CompanyParty | null,
): Record<string, unknown> {
  const ourName = company?.legal_name?.trim() || tenant?.name?.trim()
  const ourBin = company?.bin?.trim() || tenant?.bin?.trim()
  if (!ourName) return fields
  if (sellerPartyInitialized(fields)) return fields

  let next = setPartyLegalName(fields, 'seller', ourName)
  if (ourBin) {
    next = setFieldValue(next, SELLER_BIN_PATH, ourBin)
  }
  return next
}
