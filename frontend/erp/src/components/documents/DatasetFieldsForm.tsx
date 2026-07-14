import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import { applyCounterpartyToFields } from '@/lib/applyCounterpartyToFields'
import { CounterpartyCombobox } from '@/components/counterparties/CounterpartyCombobox'
import { ContractCombobox } from '@/components/contracts/ContractCombobox'
import { clearParentContractFields, isFieldRequiredForDocumentKind, isFieldVisibleForDocumentKind } from '@/lib/documentKind'
import { DocumentCardForm } from '@/components/documents/DocumentCardForm'
import { DocumentCardShell } from '@/components/documents/DocumentCardShell'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { getDocumentCardLayout } from '@/lib/documentCardLayouts'
import type { Counterparty, DatasetFieldDef, DatasetSection } from '@/lib/types'
import { fieldUsesSelect, getFieldSelectOptions } from '@/lib/fieldSelectOptions'
import { DocumentBindingFields } from '@/components/documents/DocumentBindingFields'
import { buildRuKeysFromSections, toDocxPlaceholder } from '@/lib/templatePlaceholders'

interface DatasetFieldsFormProps {
  sections: DatasetSection[]
  fields: Record<string, unknown>
  onChange?: (fields: Record<string, unknown>) => void
  readOnly?: boolean
  compact?: boolean
  datasetId?: string | null
  documentStatus?: string | null
  cardTitle?: string | null
  cardSubtitle?: string | null
  documentId?: string | null
  cardMode?: 'create' | 'view'
  showCardShell?: boolean
  useCardLayout?: boolean
  highlightMissingPaths?: Set<string>
  readOnlyPaths?: Set<string>
  /** Show ``{{ word_key }}`` badges from dataset placeholder metadata. */
  showWordPlaceholders?: boolean
  /** Вид документа, основной договор и связи для legal. */
  showDocumentBinding?: boolean
}

function isCounterpartyField(field: DatasetFieldDef): boolean {
  if (field.type === 'counterparty') return true
  return /parties\[role=(seller|buyer)\]\.legal_name$/.test(field.path)
    || field.path === 'lessor_name'
    || field.path === 'lessee_name'
}

function FieldInput({
  field,
  value,
  fields,
  onChange,
  onFieldsChange,
  onSelectCounterparty,
  readOnly,
  currentDocumentId,
}: {
  field: DatasetFieldDef
  value: unknown
  fields: Record<string, unknown>
  onChange: (v: string) => void
  onFieldsChange?: (fields: Record<string, unknown>) => void
  onSelectCounterparty?: (cp: Counterparty) => void
  readOnly?: boolean
  currentDocumentId?: string | null
}) {
  const str = value == null ? '' : String(value)
  const options = getFieldSelectOptions(field)
  const isSelect = fieldUsesSelect(field)

  if (readOnly) {
    const display = isSelect
      ? options.find((o) => o.value === str)?.label ?? str
      : str
    return (
      <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
        {display || <span className="text-slate-400">—</span>}
      </div>
    )
  }

  if (isCounterpartyField(field)) {
    return (
      <CounterpartyCombobox
        value={str}
        onChange={onChange}
        onSelectCounterparty={onSelectCounterparty}
        readOnly={readOnly}
        placeholder={`Введите ${field.label.toLowerCase()}…`}
      />
    )
  }

  if (field.type === 'contract') {
    const contractId = String(getFieldValue(fields, 'admin.parent_contract_id') ?? '')
    const contractNumber = String(getFieldValue(fields, 'admin.parent_contract_number') ?? str)
    const parentDocumentId = String(getFieldValue(fields, 'admin.parent_document_id') ?? '')
    return (
      <ContractCombobox
        contractId={contractId}
        contractNumber={contractNumber}
        documentId={parentDocumentId || undefined}
        readOnly={readOnly}
        excludeDocumentId={currentDocumentId ?? undefined}
        onChange={({ contractId: nextId, contractNumber: nextNumber, documentId: nextDocId }) => {
          if (!onFieldsChange) return
          const safeDocId = nextDocId && nextDocId !== currentDocumentId ? nextDocId : ''
          let next = setFieldValue(fields, 'admin.parent_contract_id', nextId)
          next = setFieldValue(next, 'admin.parent_contract_number', nextNumber)
          next = setFieldValue(next, 'admin.parent_document_id', safeDocId)
          onFieldsChange(next)
        }}
      />
    )
  }

  if (isSelect) {
    return (
      <Select
        value={str}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Выберите ${field.label.toLowerCase()}`}
        options={options}
      />
    )
  }

  const inputType = field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'

  return (
    <Input
      type={inputType}
      value={str}
      onChange={(e) => onChange(e.target.value)}
      placeholder={field.label}
    />
  )
}

export function DatasetFieldsForm({
  sections,
  fields,
  onChange,
  readOnly = false,
  compact = false,
  datasetId,
  documentStatus,
  cardTitle,
  cardSubtitle,
  documentId,
  cardMode = 'view',
  showCardShell = true,
  useCardLayout = true,
  highlightMissingPaths,
  readOnlyPaths,
  showWordPlaceholders = false,
  showDocumentBinding = false,
}: DatasetFieldsFormProps) {
  const cardLayout = useCardLayout ? getDocumentCardLayout(datasetId) : null
  const ruKeys = useMemo(
    () => (showWordPlaceholders ? buildRuKeysFromSections(sections) : null),
    [sections, showWordPlaceholders],
  )

  if (cardLayout) {
    const form = (
      <DocumentCardForm
        documentId={documentId}
        layout={cardLayout}
        fields={fields}
        onChange={onChange}
        readOnly={readOnly}
        mode={cardMode}
        documentStatus={documentStatus}
        compact={compact}
      />
    )
    const binding = showDocumentBinding ? (
      <DocumentBindingFields
        fields={fields}
        onChange={onChange}
        readOnly={readOnly}
        documentId={documentId}
        sections={sections}
        compact={compact}
      />
    ) : null
    if (!showCardShell) {
      return (
        <>
          {binding}
          {form}
        </>
      )
    }
    return (
      <DocumentCardShell
        layout={cardLayout}
        onVersionsClick={() => window.alert('История версий — в разработке')}
        versionsDisabled={cardMode !== 'view'}
        title={cardTitle ?? undefined}
        subtitle={cardSubtitle ?? undefined}
        documentId={documentId}
        mode={cardMode}
      >
        {binding}
        {form}
      </DocumentCardShell>
    )
  }

  const update = (path: string, raw: string, type: string) => {
    if (!onChange) return
    let value: unknown = raw
    if (type === 'number' && raw !== '') value = Number(raw)
    let updated = setFieldValue(fields, path, value)
    if (path === 'admin.document_kind' && raw === 'main_contract') {
      updated = clearParentContractFields(updated)
    }
    onChange(updated)
  }

  const binding = showDocumentBinding ? (
    <DocumentBindingFields
      fields={fields}
      onChange={onChange}
      readOnly={readOnly}
      documentId={documentId}
      sections={sections}
      compact={compact}
    />
  ) : null

  return (
    <div className={cn('space-y-4', compact && 'space-y-3')}>
      {binding}
      {sections.map((section) => (
        <div key={section.id} className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <h3 className="text-sm font-semibold text-slate-900">{section.title}</h3>
          </div>
          <div className={cn('grid gap-3 p-4', compact ? 'sm:grid-cols-1' : 'sm:grid-cols-2')}>
            {section.fields.filter((field, index, fieldsInSection) =>
              fieldsInSection.findIndex((f) => f.path === field.path) === index,
            ).map((field) => {
              if (!isFieldVisibleForDocumentKind(field.path, fields, field)) return null
              const value = getFieldValue(fields, field.path)
              const isRequired = isFieldRequiredForDocumentKind(field, fields)
              const isMissing = highlightMissingPaths?.has(field.path)
              const fieldReadOnly = readOnly || readOnlyPaths?.has(field.path)
              return (
                <div
                  key={`${section.id}:${field.path}`}
                  className={cn(
                    field.path.includes('[') || (field.type === 'string' && field.path.includes('.')) || field.type === 'contract'
                      ? 'sm:col-span-2'
                      : '',
                    isMissing && 'rounded-md ring-1 ring-red-300 bg-red-50/40 p-1 -m-1',
                  )}
                >
                  <label className="mb-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-slate-600">
                    <span>{field.label}</span>
                    {isRequired && <span className="text-red-500">*</span>}
                    {field.priority === 'recommended' && (
                      <span className="text-[10px] font-normal text-slate-400">рекомендуется</span>
                    )}
                    {showWordPlaceholders && ruKeys && (
                      <code className="rounded border border-dashed border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-normal text-slate-500">
                        {toDocxPlaceholder(field.path, field.label, ruKeys)}
                      </code>
                    )}
                  </label>
                  <FieldInput
                    field={field}
                    value={value}
                    fields={fields}
                    readOnly={fieldReadOnly}
                    currentDocumentId={documentId}
                    onChange={(v) => update(field.path, v, field.type)}
                    onFieldsChange={onChange}
                    onSelectCounterparty={
                      isCounterpartyField(field) && onChange
                        ? (cp) => onChange(applyCounterpartyToFields(fields, field.path, cp))
                        : undefined
                    }
                  />
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
