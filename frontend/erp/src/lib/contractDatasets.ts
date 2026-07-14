import { resolveContractDocType } from '@/lib/fieldSelectOptions'

export const TRADE_DATASET_ID = 'legal_trade_contract'

export const TRADE_DOC_TYPES = new Set([
  'supply_contract',
  'service_contract',
  'lease_contract',
  'framework_agreement',
  'work_contract',
  'agency_agreement',
])

/** Dataset per contract doc type — supply fields match Word template placeholders. */
export const CONTRACT_DOC_TYPE_DATASET: Record<string, string> = {
  supply_contract: 'legal_supply_contract',
  service_contract: 'legal_service_contract',
  lease_contract: 'legal_lease_contract',
  framework_agreement: TRADE_DATASET_ID,
  work_contract: TRADE_DATASET_ID,
  agency_agreement: TRADE_DATASET_ID,
}

export function datasetForContractDocType(docType: string | null | undefined): string | null {
  if (!docType) return null
  return CONTRACT_DOC_TYPE_DATASET[docType] ?? (TRADE_DOC_TYPES.has(docType) ? TRADE_DATASET_ID : null)
}

const SUBTYPE_TO_DOC_TYPE: Record<string, string> = {
  supply: 'supply_contract',
  service: 'service_contract',
  lease: 'lease_contract',
}

export function contractDocTypeFromRegistry(contract: {
  contract_subtype?: string | null
  admin?: Record<string, unknown> | null
  doc_type?: string | null
}): string | null {
  if (contract.doc_type) {
    const resolved = resolveContractDocType(contract.doc_type)
    if (resolved) return resolved
  }
  const adminType = contract.admin?.document_type
  if (typeof adminType === 'string' && adminType.trim()) {
    const resolved = resolveContractDocType(adminType)
    if (resolved) return resolved
  }
  const sub = contract.contract_subtype
  if (sub && SUBTYPE_TO_DOC_TYPE[sub]) return SUBTYPE_TO_DOC_TYPE[sub]
  return null
}

export function docTypeFromDatasetId(datasetId: string | null | undefined): string | null {
  if (!datasetId) return null
  for (const [docType, mapped] of Object.entries(CONTRACT_DOC_TYPE_DATASET)) {
    if (mapped === datasetId) return docType
  }
  return null
}

export function extractContractDocType(
  fields: Record<string, unknown>,
  hintDocType?: string | null,
): string | null {
  const candidates: unknown[] = [
    fields.doc_type,
    typeof fields.admin === 'object' && fields.admin !== null
      ? (fields.admin as Record<string, unknown>).document_type
      : null,
    fields.contract_subtype,
    docTypeFromDatasetId(typeof fields._dataset_id === 'string' ? fields._dataset_id : null),
    hintDocType,
  ]
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const resolved = resolveContractDocType(raw)
    if (resolved && datasetForContractDocType(resolved)) return resolved
  }
  return null
}

/** Field visibility for legal contracts — same tiers as creation wizard. */
export function contractFieldsCardMode(category?: string | null): 'create' | 'view' {
  return category === 'legal' ? 'create' : 'view'
}

/** Resolve dataset for contract fields — template binding wins, then doc_type. */
export function resolveContractDatasetId(
  fields: Record<string, unknown>,
  options?: {
    extractionDatasetId?: string | null
    category?: string | null
    hintDocType?: string | null
    hintTemplateDatasetId?: string | null
  },
): string | null {
  if (options?.hintTemplateDatasetId) return options.hintTemplateDatasetId
  if (fields._template_id && typeof fields._dataset_id === 'string' && fields._dataset_id.trim()) {
    return fields._dataset_id
  }
  const fromDocType = datasetForContractDocType(extractContractDocType(fields, options?.hintDocType))
  if (fromDocType) return fromDocType
  if (typeof fields._dataset_id === 'string' && fields._dataset_id.trim()) {
    return fields._dataset_id
  }
  if (options?.extractionDatasetId) return options.extractionDatasetId
  if (options?.category === 'legal') return TRADE_DATASET_ID
  return null
}
