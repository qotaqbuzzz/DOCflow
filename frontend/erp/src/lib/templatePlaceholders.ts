/** docxtpl keys — must match src/services/docxtpl_context.py (Russian labels). */

export function slugRu(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'поле'
}

/** Build path→key map from dataset sections (same logic as backend). */
export function buildRuKeysFromSections(
  sections: Array<{ fields: Array<{ path: string; label: string; placeholder?: string }> }>,
): Map<string, string> {
  const map = new Map<string, string>()
  const used = new Set<string>()
  for (const section of sections) {
    for (const field of section.fields) {
      const explicit = field.placeholder?.trim()
      let key = explicit || slugRu(field.label || field.path)
      let suffix = 2
      const base = key
      while (used.has(key)) {
        key = `${base}_${suffix}`
        suffix += 1
      }
      used.add(key)
      map.set(field.path, key)
    }
  }
  return map
}

export function field_path_to_docxtpl_key_en(path: string): string {
  const partyMatch = path.match(/^parties\[role=(\w+)\]\.(.+)$/)
  if (partyMatch) {
    const [, role, rest] = partyMatch
    return `party_${role}_${rest.replace(/\./g, '_')}`
  }
  return path.replace(/\./g, '_')
}

export function field_path_to_docxtpl_key(
  path: string,
  label?: string,
  ruKeys?: Map<string, string>,
): string {
  if (ruKeys?.has(path)) return ruKeys.get(path)!
  if (label) return slugRu(label)
  return field_path_to_docxtpl_key_en(path)
}

export function toDocxPlaceholder(path: string, label?: string, ruKeys?: Map<string, string>): string {
  const key = field_path_to_docxtpl_key(path, label, ruKeys)
  return `{{ ${key} }}`
}

/** Alternate party placeholder some templates use: parties_seller_legal_name */
export function toDocxPlaceholderAlternates(path: string, label?: string, ruKeys?: Map<string, string>): string[] {
  const primary = toDocxPlaceholder(path, label, ruKeys)
  const partyMatch = path.match(/^parties\[role=(\w+)\]\.(.+)$/)
  if (!partyMatch) return [primary]
  const [, role, rest] = partyMatch
  const flatRest = rest.replace(/\./g, '_')
  return [
    primary,
    `{{ parties_role_${role}_${flatRest} }}`,
    `{{ parties_${role}_${flatRest} }}`,
  ]
}

/** Text template Jinja-style: admin.contract_id → {{admin.contract_id}} */
export function toTextPlaceholder(path: string): string {
  return `{{${path}}}`
}

export function formatPlaceholder(
  path: string,
  variant: 'docx' | 'text',
  label?: string,
  ruKeys?: Map<string, string>,
): string {
  return variant === 'docx' ? toDocxPlaceholder(path, label, ruKeys) : toTextPlaceholder(path)
}
