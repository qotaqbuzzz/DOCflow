/** Default extraction dataset when document has no extraction dataset_id yet. */
export function defaultDatasetForCategory(category?: string | null): string | null {
  switch (category) {
    case 'legal':
      return 'legal_trade_contract'
    case 'accounting':
      return 'accounting_esf'
    case 'hr':
      return 'hr_employment'
    case 'bank':
      return 'bank_payment_order'
    default:
      return null
  }
}

export function isFieldsMostlyEmpty(fields: Record<string, unknown>): boolean {
  const entries = Object.entries(fields).filter(([k]) => !k.startsWith('_'))
  if (!entries.length) return true
  return entries.every(([, v]) => {
    if (v == null || v === '') return true
    if (Array.isArray(v)) return v.length === 0
    if (typeof v === 'object') return Object.keys(v as object).length === 0
    return false
  })
}
