import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import { datasetHasFieldPath } from '@/lib/datasetSections'
import {
  clearParentContractFields,
  DOCUMENT_KIND_OPTIONS,
  MAIN_DOCUMENT_KIND,
  requiresParentContract,
  resolveDocumentKind,
} from '@/lib/documentKind'
import { ContractCombobox } from '@/components/contracts/ContractCombobox'
import { DocumentRelatedSection } from '@/components/documents/DocumentRelatedSection'
import { Select } from '@/components/ui/Select'
import type { DatasetSection } from '@/lib/types'

interface DocumentBindingFieldsProps {
  fields: Record<string, unknown>
  onChange?: (fields: Record<string, unknown>) => void
  readOnly?: boolean
  documentId?: string | null
  sections?: DatasetSection[]
  compact?: boolean
}

export function DocumentBindingFields({
  fields,
  onChange,
  readOnly = false,
  documentId,
  sections,
  compact = false,
}: DocumentBindingFieldsProps) {
  const documentKind = resolveDocumentKind(fields)
  const isChildDocument = requiresParentContract(documentKind)
  const showKindField = !datasetHasFieldPath(sections, 'admin.document_kind')
  const showParentField = isChildDocument && !datasetHasFieldPath(sections, 'admin.parent_contract_id')

  if (!showKindField && !isChildDocument) return null

  const updateKind = (raw: string) => {
    if (!onChange) return
    let next = setFieldValue(fields, 'admin.document_kind', raw)
    if (raw === MAIN_DOCUMENT_KIND) {
      next = clearParentContractFields(next)
    }
    onChange(next)
  }

  const parentNumber = String(getFieldValue(fields, 'admin.parent_contract_number') ?? '')
  const parentContractId = String(getFieldValue(fields, 'admin.parent_contract_id') ?? '')
  const parentDocumentId = String(getFieldValue(fields, 'admin.parent_document_id') ?? '')

  return (
    <div className={compact ? 'mb-3 space-y-3' : 'mb-4 space-y-4'}>
      {showKindField && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <h3 className="text-sm font-semibold text-slate-900">Вид документа</h3>
          </div>
          <div className="p-4">
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Вид документа</label>
            {readOnly ? (
              <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                {DOCUMENT_KIND_OPTIONS.find((o) => o.value === documentKind)?.label ?? documentKind}
              </div>
            ) : (
              <Select
                value={documentKind}
                onChange={(e) => updateKind(e.target.value)}
                options={DOCUMENT_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
            )}
          </div>
        </div>
      )}

      {showParentField && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <h3 className="text-sm font-semibold text-slate-900">Основной договор</h3>
          </div>
          <div className="p-4">
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              Основной договор <span className="text-red-500">*</span>
            </label>
            <ContractCombobox
              contractId={parentContractId}
              contractNumber={parentNumber}
              documentId={parentDocumentId || undefined}
              readOnly={readOnly}
              excludeDocumentId={documentId ?? undefined}
              onChange={({ contractId: nextId, contractNumber: nextNumber, documentId: nextDocId }) => {
                if (!onChange) return
                const safeDocId = nextDocId && nextDocId !== documentId ? nextDocId : ''
                let next = setFieldValue(fields, 'admin.parent_contract_id', nextId)
                next = setFieldValue(next, 'admin.parent_contract_number', nextNumber)
                next = setFieldValue(next, 'admin.parent_document_id', safeDocId)
                onChange(next)
              }}
            />
          </div>
        </div>
      )}

      {isChildDocument && documentId && (
        <DocumentRelatedSection documentId={documentId} compact={compact} />
      )}
    </div>
  )
}
