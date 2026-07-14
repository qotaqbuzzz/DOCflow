import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'

export const MAIN_DOCUMENT_KIND = 'main_contract'

export const DOCUMENT_KIND_OPTIONS = [
  { value: 'main_contract', label: 'Основной договор' },
  { value: 'supplemental_agreement', label: 'Дополнительное соглашение' },
  { value: 'appendix', label: 'Приложение' },
  { value: 'specification', label: 'Спецификация' },
  { value: 'amendment', label: 'Изменение условий' },
  { value: 'protocol', label: 'Протокол согласования' },
] as const

const KIND_BY_LABEL = new Map(
  DOCUMENT_KIND_OPTIONS.map((o) => [o.label.toLowerCase(), o.value]),
)

const CHILD_KINDS = new Set<string>(
  DOCUMENT_KIND_OPTIONS.map((o) => o.value).filter((v) => v !== MAIN_DOCUMENT_KIND),
)

const CHILD_KINDS_WITH_PARENT_REF = new Set([
  'supplemental_agreement',
  'specification',
])

const PARENT_CONTRACT_PATHS = new Set([
  'admin.parent_contract_id',
  'admin.parent_contract_number',
  'admin.parent_document_id',
  'parent_contract_id',
  'parent_contract_number',
  'parent_document_id',
  'linked_contract_id',
])

export function normalizeDocumentKind(kind: unknown): string | null {
  if (kind == null || kind === '') return null
  const raw = String(kind).trim()
  if (!raw) return null
  if (raw === MAIN_DOCUMENT_KIND || CHILD_KINDS.has(raw)) return raw
  return KIND_BY_LABEL.get(raw.toLowerCase()) ?? null
}

export function requiresParentContract(kind: string | null | undefined): boolean {
  const normalized = normalizeDocumentKind(kind)
  if (!normalized) return false
  return CHILD_KINDS.has(normalized)
}

export function childKindRequiresParentRef(kind: string | null | undefined): boolean {
  const normalized = normalizeDocumentKind(kind)
  return !!normalized && CHILD_KINDS_WITH_PARENT_REF.has(normalized)
}

export function resolveDocumentKind(fields: Record<string, unknown>): string {
  const candidates = [
    getFieldValue(fields, 'admin.document_kind'),
    getFieldValue(fields, 'document_kind'),
    fields.document_kind,
  ]
  for (const candidate of candidates) {
    const normalized = normalizeDocumentKind(candidate)
    if (normalized) return normalized
  }
  return MAIN_DOCUMENT_KIND
}

export function shouldShowParentContractFields(fields: Record<string, unknown>): boolean {
  return requiresParentContract(resolveDocumentKind(fields))
}

export function isParentContractField(path: string): boolean {
  return PARENT_CONTRACT_PATHS.has(path)
}

export function isFieldVisibleForDocumentKind(
  path: string,
  fields: Record<string, unknown>,
  field?: { type?: string },
): boolean {
  if (field?.type === 'contract' || isParentContractField(path)) {
    return shouldShowParentContractFields(fields)
  }
  return true
}

export function isFieldRequiredForDocumentKind(
  field: { path: string; priority?: string; type?: string },
  fields: Record<string, unknown>,
): boolean {
  if (field.priority === 'required') return true
  if (field.path === 'admin.parent_contract_id' || field.type === 'contract') {
    return shouldShowParentContractFields(fields)
  }
  return false
}

export function clearParentContractFields(fields: Record<string, unknown>): Record<string, unknown> {
  let next = fields
  for (const path of PARENT_CONTRACT_PATHS) {
    if (path.startsWith('admin.')) {
      next = setFieldValue(next, path, '')
    } else if (path in next) {
      next = { ...next, [path]: '' }
    }
  }
  return next
}
