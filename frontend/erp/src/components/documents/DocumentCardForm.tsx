import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import { applyCounterpartyToFields } from '@/lib/applyCounterpartyToFields'
import { partyRoleFromLegalNamePath, setPartyLegalName } from '@/lib/applyTenantToContractFields'
import { CounterpartyCombobox } from '@/components/counterparties/CounterpartyCombobox'
import { ContractCombobox } from '@/components/contracts/ContractCombobox'
import { clearParentContractFields, isFieldRequiredForDocumentKind, isFieldVisibleForDocumentKind } from '@/lib/documentKind'
import {
  defaultCollapsedSectionIds,
  isFieldVisibleForCardMode,
  isSectionVisibleForCardMode,
} from '@/lib/fieldTiers'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import type { Counterparty } from '@/lib/types'
import type { CardFieldDef, CardSectionDef, DocumentCardLayout, TableColumnDef } from '@/lib/documentCardLayouts'
import { fieldUsesSelect, getFieldSelectOptions } from '@/lib/fieldSelectOptions'
import { ChevronDown } from 'lucide-react'

function isCounterpartyField(field: CardFieldDef): boolean {
  if (field.type === 'counterparty') return true
  return /parties\[role=(seller|buyer)\]\.legal_name$/.test(field.path)
    || field.path === 'lessor_name'
    || field.path === 'lessee_name'
    || field.path === 'seller_bin'
}

function resolveFieldValue(fields: Record<string, unknown>, field: CardFieldDef): unknown {
  if (field.path.startsWith('_')) return undefined
  const direct = getFieldValue(fields, field.path)
  if (direct != null && direct !== '') return direct
  for (const alt of field.alternates ?? []) {
    const altValue = getFieldValue(fields, alt)
    if (altValue != null && altValue !== '') return altValue
  }
  return direct
}

function formatDisplayValue(value: unknown, field: CardFieldDef): string {
  if (value == null || value === '') return ''
  if (field.type === 'number' && typeof value === 'number') {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value)
  }
  if (field.type === 'boolean') return value ? 'Да' : 'Нет'
  return String(value)
}

function DataTableSection({
  rows,
  columns,
  emptyLabel = 'Нет записей',
}: {
  rows: Array<Record<string, unknown>>
  columns: TableColumnDef[]
  emptyLabel?: string
}) {
  if (!rows.length) {
    return <p className="py-2 text-sm text-slate-400">{emptyLabel}</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-600">
            {columns.map((col) => (
              <th key={col.key} className="px-3 py-2">{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-slate-100">
              {columns.map((col) => (
                <td key={col.key} className="px-3 py-2 text-slate-800">
                  {row[col.key] == null || row[col.key] === '' ? '—' : String(row[col.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TagsSection({ items, emptyLabel = 'Нет данных' }: { items: unknown[]; emptyLabel?: string }) {
  if (!items.length) {
    return <p className="py-2 text-sm text-slate-400">{emptyLabel}</p>
  }
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item, i) => (
        <span
          key={i}
          className="inline-flex rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
        >
          {typeof item === 'object' ? JSON.stringify(item) : String(item)}
        </span>
      ))}
    </div>
  )
}

function CardFieldControl({
  field,
  value,
  fields,
  onChange,
  onFieldsChange,
  onSelectCounterparty,
  readOnly,
  mode,
  currentDocumentId,
}: {
  field: CardFieldDef
  value: unknown
  fields: Record<string, unknown>
  onChange?: (v: string) => void
  onFieldsChange?: (fields: Record<string, unknown>) => void
  onSelectCounterparty?: (cp: Counterparty) => void
  readOnly?: boolean
  mode?: 'create' | 'view'
  currentDocumentId?: string | null
}) {
  const locked = readOnly || (field.readOnly && mode === 'create')
  const str = value == null ? '' : String(value)
  const options = getFieldSelectOptions(field)
  const isSelect = fieldUsesSelect(field)
  const isTextarea = field.type === 'text' || (field.colSpan === 3 && field.type !== 'contract')

  if (field.type === 'contract') {
    const contractId = String(getFieldValue(fields, 'admin.parent_contract_id') ?? '')
    const contractNumber = String(getFieldValue(fields, 'admin.parent_contract_number') ?? str)
    const parentDocumentId = String(getFieldValue(fields, 'admin.parent_document_id') ?? '')
    return (
      <ContractCombobox
        contractId={contractId}
        contractNumber={contractNumber}
        documentId={parentDocumentId || undefined}
        readOnly={locked}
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

  if (locked) {
    if (isCounterpartyField(field)) {
      return (
        <CounterpartyCombobox
          value={str}
          onChange={() => {}}
          readOnly
          placeholder={`Введите ${field.label.toLowerCase()}…`}
        />
      )
    }
    const display = isSelect
      ? options.find((o) => o.value === str)?.label ?? str
      : formatDisplayValue(value, field)
    return (
      <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
        {display || <span className="text-slate-400">—</span>}
      </div>
    )
  }

  if (field.type === 'boolean') {
    return (
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-blue-600"
          checked={Boolean(value)}
          onChange={(e) => onChange?.(e.target.checked ? 'true' : 'false')}
        />
        <span>{Boolean(value) ? 'Да' : 'Нет'}</span>
      </label>
    )
  }

  if (isTextarea) {
    return (
      <textarea
        rows={3}
        value={str}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={field.label}
        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
      />
    )
  }

  if (isCounterpartyField(field)) {
    return (
      <CounterpartyCombobox
        value={str}
        onChange={(v) => onChange?.(v)}
        onSelectCounterparty={onSelectCounterparty}
        placeholder={`Введите ${field.label.toLowerCase()}…`}
      />
    )
  }

  if (isSelect) {
    return (
      <Select
        value={str}
        onChange={(e) => onChange?.(e.target.value)}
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
      onChange={(e) => onChange?.(e.target.value)}
      placeholder={field.label}
    />
  )
}

function CardFieldCell({
  field,
  fields,
  onChange,
  readOnly,
  mode,
  compact,
  currentDocumentId,
}: {
  field: CardFieldDef
  fields: Record<string, unknown>
  onChange?: (fields: Record<string, unknown>) => void
  readOnly?: boolean
  mode?: 'create' | 'view'
  compact?: boolean
  currentDocumentId?: string | null
}) {
  if (field.path.startsWith('_') || field.kind === 'open-link' || field.kind === 'status') return null

  if (!isFieldVisibleForDocumentKind(field.path, fields, field)) return null

  const partyRole = partyRoleFromLegalNamePath(field.path)
  const value = partyRole
    ? getFieldValue(fields, field.path)
    : resolveFieldValue(fields, field)
  const isRequired = isFieldRequiredForDocumentKind(field, fields)
  const wide = field.colSpan === 3 || field.type === 'text' || field.type === 'contract'

  const update = (raw: string) => {
    if (!onChange || field.path.startsWith('_')) return
    let next: unknown = raw
    if (field.type === 'number' && raw !== '') next = Number(raw)
    if (field.type === 'boolean') next = raw === 'true'
    let updated = partyRole
      ? setPartyLegalName(fields, partyRole, String(next))
      : setFieldValue(fields, field.path, next)
    if (field.path === 'admin.document_kind' && raw === 'main_contract') {
      updated = clearParentContractFields(updated)
    }
    onChange(updated)
  }

  return (
    <div className={cn(!compact && wide && 'sm:col-span-2')}>
      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-600">
        {field.label}
        {isRequired && <span className="text-red-500">*</span>}
      </label>
      <CardFieldControl
        field={field}
        value={value}
        fields={fields}
        readOnly={readOnly}
        mode={mode}
        onChange={update}
        onFieldsChange={onChange}
        currentDocumentId={currentDocumentId}
        onSelectCounterparty={
          isCounterpartyField(field) && onChange
            ? (cp) => onChange(applyCounterpartyToFields(fields, field.path, cp))
            : undefined
        }
      />
    </div>
  )
}

function CardSection({
  section,
  fields,
  onChange,
  readOnly,
  mode,
  compact,
  collapsed,
  onToggle,
  currentDocumentId,
}: {
  section: CardSectionDef
  fields: Record<string, unknown>
  onChange?: (fields: Record<string, unknown>) => void
  readOnly?: boolean
  mode?: 'create' | 'view'
  compact?: boolean
  collapsed?: boolean
  onToggle?: () => void
  currentDocumentId?: string | null
}) {
  if (!isSectionVisibleForCardMode(section.id, section.tier, mode ?? 'view')) {
    return null
  }

  if (section.layout === 'table' && section.tableKey && section.columns) {
    const raw = getFieldValue(fields, section.tableKey)
    const rows = Array.isArray(raw)
      ? raw.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
      : []
    return (
      <div className="rounded-lg border border-slate-200 bg-white">
        <header className="border-b border-slate-100 px-4 py-2.5">
          <h4 className="text-sm font-semibold text-slate-900">{section.title}</h4>
        </header>
        <div className="p-4">
          <DataTableSection rows={rows} columns={section.columns} />
        </div>
      </div>
    )
  }

  if (section.layout === 'tags' && section.tableKey) {
    const raw = getFieldValue(fields, section.tableKey)
    const items = Array.isArray(raw) ? raw : []
    return (
      <div className="rounded-lg border border-slate-200 bg-white">
        <header className="border-b border-slate-100 px-4 py-2.5">
          <h4 className="text-sm font-semibold text-slate-900">{section.title}</h4>
        </header>
        <div className="p-4">
          <TagsSection items={items} />
        </div>
      </div>
    )
  }

  const visibleFields = section.fields.filter(
    (f) => !f.path.startsWith('_') && f.kind !== 'open-link' && f.kind !== 'status' && f.group !== 'inline'
      && isFieldVisibleForDocumentKind(f.path, fields, f)
      && isFieldVisibleForCardMode(f.path, f.tier, section.tier, mode ?? 'view'),
  )
  const inlineFields = section.fields.filter(
    (f) => f.group === 'inline' && isFieldVisibleForCardMode(f.path, f.tier, section.tier, mode ?? 'view'),
  )

  if (!visibleFields.length && !inlineFields.length) return null

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <h4 className="text-sm font-semibold text-slate-900">{section.title}</h4>
          <ChevronDown
            className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', collapsed && '-rotate-90')}
          />
        </button>
      </header>
      {!collapsed && (
        <div className={cn('grid gap-3 p-4', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
          {visibleFields.map((field) => (
            <CardFieldCell
              key={`${section.id}:${field.path}`}
              field={field}
              fields={fields}
              onChange={onChange}
              readOnly={readOnly}
              mode={mode}
              compact={compact}
              currentDocumentId={currentDocumentId}
            />
          ))}
          {inlineFields.length > 0 && (
            <div className={cn('flex flex-wrap gap-4', !compact && 'sm:col-span-2')}>
              {inlineFields.map((field) => {
                const value = resolveFieldValue(fields, field)
                return (
                  <label key={field.path} className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      checked={Boolean(value)}
                      disabled={readOnly}
                      onChange={(e) => {
                        if (!onChange) return
                        onChange(setFieldValue(fields, field.path, e.target.checked))
                      }}
                    />
                    {field.label}
                  </label>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export interface DocumentCardFormProps {
  documentId?: string | null
  layout: DocumentCardLayout
  fields: Record<string, unknown>
  onChange?: (fields: Record<string, unknown>) => void
  readOnly?: boolean
  mode?: 'create' | 'view'
  documentStatus?: string | null
  compact?: boolean
}

export function DocumentCardForm({
  documentId,
  layout,
  fields,
  onChange,
  readOnly = false,
  mode = 'view',
  compact = false,
}: DocumentCardFormProps) {
  const sections = useMemo(
    () => layout.sections.filter((s) => s.placement === 'main' || s.placement === 'sidebar'),
    [layout.sections],
  )

  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    () => defaultCollapsedSectionIds(sections, mode),
  )

  const toggleSection = (sectionId: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev)
      if (next.has(sectionId)) next.delete(sectionId)
      else next.add(sectionId)
      return next
    })
  }

  const sectionsToRender = sections.filter((s) =>
    isSectionVisibleForCardMode(s.id, s.tier, mode),
  )

  return (
    <div className={cn('space-y-4', compact && 'space-y-3')}>
      {mode === 'create' && sections.some((s) => s.tier === 'registry') && (
        <p className="text-[11px] leading-relaxed text-slate-500">
          Дополнительные поля и правовой блок свёрнуты — разверните при необходимости.
        </p>
      )}
      {sectionsToRender.map((section) => (
        <CardSection
          key={section.id}
          section={section}
          fields={fields}
          onChange={onChange}
          readOnly={readOnly}
          mode={mode}
          compact={compact}
          collapsed={collapsedSections.has(section.id)}
          onToggle={() => toggleSection(section.id)}
          currentDocumentId={documentId}
        />
      ))}
    </div>
  )
}
