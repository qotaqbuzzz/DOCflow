import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import { MAIN_DOCUMENT_KIND, normalizeDocumentKind, requiresParentContract, clearParentContractFields } from '@/lib/documentKind'
import { enrichFieldsFromConstruct } from '@/lib/constructorFieldSync'
import { resolveContractDocType } from '@/lib/fieldSelectOptions'

function ensurePartyNames(parties: unknown): unknown {
  if (!Array.isArray(parties)) return parties
  return parties.map((item) => {
    if (typeof item !== 'object' || item === null) return item
    const party = { ...(item as Record<string, unknown>) }
    if (party.legal_name == null && party.name) party.legal_name = party.name
    if (party.name == null && party.legal_name) party.name = party.legal_name
    return party
  })
}

/** Map flat extraction / contract fields into nested document card paths. */
export function normalizeContractFields(fields: Record<string, unknown>): Record<string, unknown> {
  let next = structuredClone(fields)

  const setIfEmpty = (path: string, value: unknown) => {
    if (value == null || value === '') return
    const current = getFieldValue(next, path)
    if (current == null || current === '') {
      next = setFieldValue(next, path, value)
    }
  }

  setIfEmpty('admin.contract_id', next.contract_number)
  setIfEmpty('admin.signing_date', next.contract_date)
  setIfEmpty('admin.effective_date', next.valid_from)
  setIfEmpty('lifecycle.expiration_date', next.valid_until)
  setIfEmpty('financial.total_contract_value', next.total_amount)
  setIfEmpty('financial.currency', next.currency)
  setIfEmpty('financial.incoterms', next.incoterms)
  setIfEmpty('financial.payment_method', next.payment_method)

  if (next.parties) {
    next.parties = ensurePartyNames(next.parties)
  }

  const parties = next.parties
  if (!Array.isArray(parties) || parties.length === 0) {
    const built: Array<Record<string, unknown>> = []
    if (next.seller) built.push({ role: 'seller', legal_name: next.seller, name: next.seller })
    if (next.buyer) built.push({ role: 'buyer', legal_name: next.buyer, name: next.buyer })
    if (built.length) next.parties = built
  }

  const contractRef = getFieldValue(next, 'admin.contract_id') ?? next.contract_number
  if (contractRef && !getFieldValue(next, 'admin.contract_title')) {
    next = setFieldValue(next, 'admin.contract_title', contractRef)
  }

  const kindRaw =
    getFieldValue(next, 'admin.document_kind')
    ?? getFieldValue(next, 'document_kind')
    ?? next.document_kind
  const kind = normalizeDocumentKind(kindRaw) ?? MAIN_DOCUMENT_KIND
  next = setFieldValue(next, 'admin.document_kind', kind)

  if (!requiresParentContract(kind)) {
    next = clearParentContractFields(next)
  }

  if (!getFieldValue(next, 'admin.document_type') && next.doc_type) {
    next = setFieldValue(next, 'admin.document_type', String(next.doc_type))
  } else {
    const adminDocType = getFieldValue(next, 'admin.document_type')
    if (adminDocType != null && adminDocType !== '' && !next.doc_type) {
      const resolved = resolveContractDocType(adminDocType)
      if (resolved) next = { ...next, doc_type: resolved }
    }
    if (next.doc_type && adminDocType != null && adminDocType !== '') {
      const resolved = resolveContractDocType(adminDocType)
      if (resolved && resolved !== adminDocType) {
        next = setFieldValue(next, 'admin.document_type', resolved)
      }
    }
  }

  return enrichFieldsFromConstruct(next)
}
