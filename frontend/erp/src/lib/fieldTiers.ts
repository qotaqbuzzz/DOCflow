/** Field visibility tiers for contract card UI. */
export type FieldTier = 'create' | 'registry' | 'archive' | 'system'

/** Paths never shown as standalone inputs (set by comboboxes / system). */
export const SYSTEM_FIELD_PATHS = new Set([
  'admin.parent_document_id',
  'admin.parent_contract_number',
  'parent_document_id',
  'parent_contract_number',
])

/** Section ids hidden entirely during contract/template creation. */
export const CREATE_HIDDEN_SECTION_IDS = new Set([
  'lines',
  'payment_schedule',
  'deadlines',
  'triggers',
  'storage',
  'registration',
])

export function resolveFieldTier(
  fieldTier: FieldTier | undefined,
  sectionTier: FieldTier | undefined,
): FieldTier {
  return fieldTier ?? sectionTier ?? 'create'
}

export function isFieldPathSystem(path: string): boolean {
  return SYSTEM_FIELD_PATHS.has(path)
}

export function isSectionVisibleForCardMode(
  sectionId: string,
  sectionTier: FieldTier | undefined,
  mode: 'create' | 'view',
): boolean {
  if (mode === 'view') return true
  if (CREATE_HIDDEN_SECTION_IDS.has(sectionId)) return false
  const tier = sectionTier ?? 'create'
  if (tier === 'archive' || tier === 'system') return false
  return true
}

export function isFieldVisibleForCardMode(
  path: string,
  fieldTier: FieldTier | undefined,
  sectionTier: FieldTier | undefined,
  mode: 'create' | 'view',
): boolean {
  if (isFieldPathSystem(path)) return false
  if (mode === 'view') return true
  const tier = resolveFieldTier(fieldTier, sectionTier)
  return tier === 'create'
}

export function defaultCollapsedSectionIds(
  layoutSections: Array<{ id: string; tier?: FieldTier }>,
  mode: 'create' | 'view',
): Set<string> {
  const collapsed = new Set<string>()
  for (const section of layoutSections) {
    const tier = section.tier ?? 'create'
    if (mode === 'create' && tier === 'registry') {
      collapsed.add(section.id)
    }
    if (mode === 'view' && (tier === 'registry' || tier === 'archive')) {
      collapsed.add(section.id)
    }
  }
  return collapsed
}
