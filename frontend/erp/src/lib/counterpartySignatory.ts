import type { Counterparty, CounterpartyDetail } from '@/lib/types'

type CounterpartyLike = Partial<Counterparty> & {
  fields_json?: Record<string, unknown> | null
}

export function resolveCounterpartySignatory(cp: CounterpartyLike): string | null {
  if (cp.signatory_name?.trim()) return cp.signatory_name.trim()

  const profile = cp.fields_json
  if (!profile || typeof profile !== 'object') return null

  const contacts = profile.contacts
  if (contacts && typeof contacts === 'object') {
    for (const key of ['signatory_name', 'director_name'] as const) {
      const value = (contacts as Record<string, unknown>)[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
  }

  for (const key of ['signatory_name', 'director_name'] as const) {
    const value = profile[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }

  return null
}
