import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { saveDocumentDraft } from '@/lib/saveDocumentDraft'
import { getExecutorName } from '@/lib/executor'
import { useTenant } from '@/context/TenantContext'
import { useOurCompany } from '@/hooks/useOurCompany'
import { DatasetFieldsForm } from '@/components/documents/DatasetFieldsForm'
import { ContractCounterpartyPicker } from '@/components/documents/ContractCounterpartyPicker'
import { getDocumentCardLayout } from '@/lib/documentCardLayouts'
import { normalizeContractFields } from '@/lib/normalizeContractFields'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Input } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import { CONTRACT_TEMPLATE_OPTIONS, contractDocTypeLabel, resolveContractDocType } from '@/lib/fieldSelectOptions'
import { resolveDocumentKind, requiresParentContract, childKindRequiresParentRef } from '@/lib/documentKind'
import { resolveLegalTemplateId } from '@/lib/resolveLegalTemplate'
import type { DocTypeDef, DocumentUploadResponse } from '@/lib/types'
import { AlertCircle, Pencil, Save, Sparkles } from 'lucide-react'
import { documentCategories } from '@/lib/navigation'
import { applyTenantAsSeller } from '@/lib/applyTenantToContractFields'
import { useDocumentPreview } from '@/context/DocumentPreviewContext'
import type { DocumentFieldsActions } from '@/components/documents/DocumentFieldsPanel'
import { datasetForContractDocType } from '@/lib/contractDatasets'
import { useContractFieldsPresentation } from '@/hooks/useContractFieldsPresentation'

const CATEGORY_TO_TASK: Record<string, string> = {
  accounting: 'create_accounting',
  hr: 'create_hr',
  legal: 'create_legal',
  bank: 'create_bank',
}

const TRADE_DOC_TYPES = new Set(['supply_contract', 'service_contract', 'lease_contract'])
const LEGAL_CONTRACT_DOC_TYPES = new Set(CONTRACT_TEMPLATE_OPTIONS.map((o) => o.value))
const AUTO_CONTRACT_DOC_TYPES = LEGAL_CONTRACT_DOC_TYPES

function layoutTitle(datasetId: string | null | undefined): string | undefined {
  const layout = getDocumentCardLayout(datasetId)
  return layout?.title
}

function applyDocTypeToFields(
  fields: Record<string, unknown>,
  nextDocType: string,
  options?: { minimal?: boolean; tenant?: { name: string; bin: string } | null; company?: { legal_name?: string | null; bin?: string | null } | null },
): Record<string, unknown> {
  const skipDemo = options?.minimal || TRADE_DOC_TYPES.has(nextDocType)
  const base = skipDemo ? {} : (DEMO_FIELDS[nextDocType] ?? {})
  let next: Record<string, unknown> = { ...base, ...fields, doc_type: nextDocType }
  next = setFieldValue(next, 'admin.document_type', nextDocType)
  if (TRADE_DOC_TYPES.has(nextDocType)) {
    const datasetId = datasetForContractDocType(nextDocType)
    next = {
      ...next,
      contract_subtype: nextDocType.replace('_contract', ''),
      doc_type: nextDocType,
      ...(datasetId ? { _dataset_id: datasetId } : {}),
    }
    next = applyTenantAsSeller(next, options?.tenant, options?.company)
  }
  return next
}

function applyContractId(fields: Record<string, unknown>, contractId: string): Record<string, unknown> {
  let next = setFieldValue(fields, 'admin.contract_id', contractId)
  if (!fields.contract_number) {
    next = setFieldValue(next, 'contract_number', contractId)
  }
  next = setFieldValue(next, 'admin.contract_title', contractId)
  return next
}

const DEMO_FIELDS: Record<string, Record<string, unknown>> = {
  esf: { doc_number: 'SF-001', doc_date: '2026-06-17', seller_bin: '600101000123', buyer_bin: '123456789012', total: 1250000, vat_amount: 150000, currency: 'KZT' },
  payment_invoice: { doc_number: 'Z-001', doc_date: '2026-06-20', seller_bin: '123456789012', total: 500000, currency: 'KZT' },
  invoice: { doc_number: 'INV-100', doc_date: '2026-06-20', seller_bin: '123456789012', buyer_bin: '600101000123', total: 750000, currency: 'KZT' },
  payment_order: { doc_number: 'PP-42', payment_date: '2026-06-17', amount: 500000, counterparty_bin: '600101000123', purpose: 'Оплата по договору поставки' },
  employment_contract: { employee_name: 'Иванов Иван Иванович', employee_iin: '900101300123', employer_bin: '123456789012', position: 'Бухгалтер', start_date: '2026-07-01', contract_type: 'indefinite' },
}

export interface TaskWizardProps {
  defaultCategory?: string
  defaultTask?: string
  defaultDocType?: string
  defaultTemplateId?: string
  onSuccess?: (response: DocumentUploadResponse) => void
  onDraftSaved?: (documentId: string) => void
  onRequestUploadTab?: () => void
  previewInSidebar?: boolean
  /** Match DocumentFieldsPanel layout on document detail / upload flow */
  embedded?: boolean
  /** Lift save/actions to parent toolbar (ContractWorkspace-style) */
  externalToolbar?: boolean
  onActionsChange?: (actions: DocumentFieldsActions | null) => void
}

function filterDocTypesForTask(allTypes: DocTypeDef[], taskDocTypes?: string[], taskCategory?: string): DocTypeDef[] {
  if (taskDocTypes?.length) {
    const allowed = new Set(taskDocTypes)
    return allTypes.filter((d) => allowed.has(d.doc_type))
  }
  if (taskCategory) return allTypes.filter((d) => d.category === taskCategory)
  return allTypes
}

export function TaskWizard({ defaultCategory, defaultTask, defaultDocType, defaultTemplateId, onSuccess, onDraftSaved, onRequestUploadTab, previewInSidebar = true, embedded = false, externalToolbar = false, onActionsChange }: TaskWizardProps) {
  const { tenantId, tenant } = useTenant()
  const { profile: companyProfile } = useOurCompany()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { openTemplatePreview, closeTemplatePreview, contractDraft, closeOnlyOfficeAndWaitForSave, openPreview } = useDocumentPreview()
  const initialTask = defaultTask ?? (defaultCategory ? CATEGORY_TO_TASK[defaultCategory] : '')
  const useMinimalFields = embedded

  const [taskId, setTaskId] = useState(initialTask)
  const [docType, setDocType] = useState(defaultDocType ?? '')
  const [pinnedTemplateId] = useState(defaultTemplateId ?? '')
  const [selectedTemplateOverride, setSelectedTemplateOverride] = useState('')
  const [fields, setFields] = useState<Record<string, unknown>>({})
  const [filename, setFilename] = useState('')
  const [outputFormat, setOutputFormat] = useState('docx')
  const [previewText, setPreviewText] = useState('')
  const [previewFormat, setPreviewFormat] = useState<'text' | 'docx'>('text')
  const [savedDocumentId, setSavedDocumentId] = useState<string | null>(null)
  const [draftSaveState, setDraftSaveState] = useState<'idle' | 'saved' | 'error'>('idle')

  const catalog = useQuery({ queryKey: ['tasks', defaultCategory], queryFn: () => api.getTasks(defaultCategory), retry: 1 })
  const formatOptions = useMemo(() => (catalog.data?.output_formats ?? []).map((f) => ({ value: f.id, label: f.label_ru })), [catalog.data?.output_formats])
  const allDocTypes = useQuery({
    queryKey: ['doc-types', defaultCategory ?? 'all'],
    queryFn: () => api.getDocTypes(defaultCategory),
    retry: 1,
  })

  const selectedTask = catalog.data?.tasks.find((t) => t.id === taskId)
  const filteredDocTypes = useMemo(() => {
    if (!allDocTypes.data || !selectedTask || selectedTask.action === 'upload_tab') return []
    return filterDocTypesForTask(allDocTypes.data, selectedTask.doc_types, selectedTask.category)
  }, [allDocTypes.data, selectedTask])

  const displayFields = useMemo(() => normalizeContractFields(fields), [fields])

  const activeDocType = useMemo(() => {
    if (embedded) {
      return resolveContractDocType(getFieldValue(displayFields, 'admin.document_type') ?? displayFields.doc_type)
    }
    return docType
  }, [embedded, displayFields, docType])

  const selectedDoc = filteredDocTypes.find((d) => d.doc_type === activeDocType)

  const legalTemplates = useQuery({
    queryKey: ['legal-templates', tenantId],
    queryFn: () => api.getLegalTemplates(tenantId!),
    enabled: !!tenantId,
    retry: 1,
  })

  const matchingTemplates = useMemo(
    () => (legalTemplates.data?.items ?? []).filter(
      (t) => t.doc_type === activeDocType && (pinnedTemplateId ? true : !t.is_builtin),
    ),
    [legalTemplates.data?.items, activeDocType, pinnedTemplateId],
  )

  const wizardPinned = embedded && !!defaultDocType && !!pinnedTemplateId

  const resolvedTemplateId = useMemo(
    () => resolveLegalTemplateId(
      legalTemplates.data?.items ?? [],
      activeDocType,
      selectedTemplateOverride || pinnedTemplateId || undefined,
    ),
    [legalTemplates.data?.items, activeDocType, selectedTemplateOverride, pinnedTemplateId],
  )

  const selectedTemplate = useQuery({
    queryKey: ['legal-template', resolvedTemplateId, tenantId],
    queryFn: () => api.getLegalTemplate(resolvedTemplateId, tenantId!),
    enabled: !!resolvedTemplateId && !!tenantId,
  })
  const templateDatasetId = selectedTemplate.data?.dataset_id ?? selectedDoc?.dataset_id ?? null
  const fieldsPresentation = useContractFieldsPresentation({
    fields: displayFields,
    category: defaultCategory,
    hintDocType: activeDocType ?? defaultDocType,
    templateDatasetId,
    boundTemplateId: resolvedTemplateId || null,
    tenantId: tenantId ?? null,
  })
  const datasetId = fieldsPresentation.datasetId
  const useCardLayout = fieldsPresentation.useCardLayout
  const showWordPlaceholders = fieldsPresentation.showWordPlaceholders
  const fieldsCardMode = fieldsPresentation.cardMode
  const dataset = useQuery({
    queryKey: ['dataset', datasetId],
    queryFn: () => api.getDataset(datasetId!),
    enabled: !!datasetId,
  })
  const fieldsKey = useMemo(() => JSON.stringify(displayFields), [displayFields])

  useEffect(() => {
    if (!resolvedTemplateId) return
    const tplDataset = selectedTemplate.data?.dataset_id
    if (!tplDataset) return
    setFields((prev) => {
      if (prev._template_id === resolvedTemplateId && prev._dataset_id === tplDataset) return prev
      return { ...prev, _template_id: resolvedTemplateId, _dataset_id: tplDataset }
    })
  }, [resolvedTemplateId, selectedTemplate.data?.dataset_id])


  const completeness = useQuery({
    queryKey: ['completeness', datasetId, fieldsKey],
    queryFn: () => api.computeCompleteness(datasetId!, displayFields),
    enabled: !!datasetId && fieldsKey !== '{}',
    staleTime: 5_000,
  })

  const missingRequiredPaths = useMemo(
    () => new Set(completeness.data?.missing_required?.map((m) => m.path) ?? []),
    [completeness.data],
  )

  const taskOptions = useMemo(
    () => (catalog.data?.tasks ?? []).filter((t) => t.action !== 'upload_tab' || onRequestUploadTab).map((t) => ({ value: t.id, label: t.label_ru })),
    [catalog.data?.tasks, onRequestUploadTab],
  )
  const typeOptions = useMemo(
    () => filteredDocTypes.map((d) => ({
      value: d.doc_type,
      label: CONTRACT_TEMPLATE_OPTIONS.find((o) => o.value === d.doc_type)?.label ?? d.label,
    })),
    [filteredDocTypes],
  )

  useEffect(() => {
    if (!taskId && taskOptions.length) {
      const preferred = initialTask && taskOptions.some((o) => o.value === initialTask) ? initialTask : taskOptions[0].value
      setTaskId(preferred)
    }
  }, [taskId, taskOptions, initialTask])

  useEffect(() => {
    if (!tenant || !activeDocType || !TRADE_DOC_TYPES.has(activeDocType)) return
    setFields((prev) => applyTenantAsSeller(prev, tenant, companyProfile))
  }, [tenantId, tenant?.name, companyProfile?.legal_name, activeDocType])

  useEffect(() => {
    if (embedded) {
      if (!defaultDocType) return
      setDocType(defaultDocType)
      setFields((prev) => {
        if (resolveContractDocType(getFieldValue(prev, 'admin.document_type'))) return prev
        return applyDocTypeToFields(prev, defaultDocType, { minimal: useMinimalFields, tenant, company: companyProfile })
      })
      return
    }
    if (!selectedTask) return
    if (selectedTask.action === 'upload_tab') {
      onRequestUploadTab?.()
      return
    }
    if (!filteredDocTypes.length) return
    const stillValid = docType && filteredDocTypes.some((d) => d.doc_type === docType)
    if (stillValid) return
    if (defaultDocType && filteredDocTypes.some((d) => d.doc_type === defaultDocType)) {
      setDocType(defaultDocType)
      setFields((prev) => applyDocTypeToFields(prev, defaultDocType, { minimal: useMinimalFields, tenant, company: companyProfile }))
      return
    }
    const preferred = selectedTask.default_doc_type
    const next = preferred && filteredDocTypes.some((d) => d.doc_type === preferred) ? preferred : filteredDocTypes[0].doc_type
    setDocType(next)
    setFields((prev) => applyDocTypeToFields(prev, next, { minimal: useMinimalFields, tenant, company: companyProfile }))
  }, [embedded, selectedTask?.id, selectedTask?.action, selectedTask?.default_doc_type, filteredDocTypes, docType, onRequestUploadTab, defaultDocType, useMinimalFields])

  const activeDocumentKind = useMemo(() => resolveDocumentKind(displayFields), [displayFields])
  const parentContractNumber = useMemo(
    () => String(getFieldValue(displayFields, 'admin.parent_contract_number') ?? '').trim(),
    [displayFields],
  )
  const needsParentRef = childKindRequiresParentRef(activeDocumentKind)

  const shouldAutoContractId = useMemo(() => {
    if (needsParentRef) return !!parentContractNumber
    if (requiresParentContract(activeDocumentKind)) return true
    return !!(activeDocType && AUTO_CONTRACT_DOC_TYPES.has(activeDocType))
  }, [needsParentRef, parentContractNumber, activeDocumentKind, activeDocType])

  const autoContractKey = `${activeDocType}:${activeDocumentKind}:${parentContractNumber}`

  const lastAutoContractKey = useRef<string | null>(null)

  useEffect(() => {
    if (!needsParentRef || shouldAutoContractId) return
    lastAutoContractKey.current = null
    setFields((prev) => {
      const cid = getFieldValue(prev, 'admin.contract_id')
      if (!cid) return prev
      let next = setFieldValue(prev, 'admin.contract_id', '')
      next = setFieldValue(next, 'admin.contract_title', '')
      if (next.contract_number) next = { ...next, contract_number: '' }
      return next
    })
  }, [needsParentRef, shouldAutoContractId])

  useEffect(() => {
    if (!tenantId || !shouldAutoContractId) return
    if (lastAutoContractKey.current === autoContractKey) return

    let cancelled = false
    api.getNextContractId(
      tenantId,
      activeDocType || undefined,
      activeDocumentKind !== 'main_contract' ? activeDocumentKind : undefined,
      needsParentRef ? parentContractNumber : undefined,
    ).then(({ contract_id }) => {
      if (cancelled) return
      lastAutoContractKey.current = autoContractKey
      setFields((prev) => applyContractId(prev, contract_id))
    }).catch(() => {})

    return () => {
      cancelled = true
    }
  }, [tenantId, shouldAutoContractId, autoContractKey, activeDocType, activeDocumentKind, needsParentRef, parentContractNumber])

  const useDocxPreview =
    selectedTemplate.data?.template_format === 'docx' ||
    (!selectedTemplate.data && (outputFormat === 'docx' || outputFormat === 'pdf' || outputFormat === 'docx_then_pdf'))

  useEffect(() => {
    if (!activeDocType || !datasetId) return
    const timer = setTimeout(async () => {
      if (useDocxPreview) {
        try {
          await api.previewGeneratedDocx(activeDocType, displayFields, tenantId ?? undefined, resolvedTemplateId || undefined)
          setPreviewFormat('docx')
          setPreviewText('')
        } catch {
          setPreviewFormat('text')
          try {
            const { text } = await api.previewGeneratedText(activeDocType, displayFields, tenantId ?? undefined, resolvedTemplateId || undefined)
            setPreviewText(text)
          } catch {
            setPreviewText('')
          }
        }
      } else {
        setPreviewFormat('text')
        try {
          const { text } = await api.previewGeneratedText(activeDocType, displayFields, tenantId ?? undefined, resolvedTemplateId || undefined)
          setPreviewText(text)
        } catch {
          setPreviewText('')
        }
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [activeDocType, displayFields, fieldsKey, datasetId, resolvedTemplateId, tenantId, useDocxPreview, outputFormat, selectedTemplate.data?.template_format])

  useEffect(() => {
    if (!previewInSidebar && !embedded) return
    if (!activeDocType) {
      closeTemplatePreview()
      return
    }
    openTemplatePreview({
      title: selectedTemplate.data?.title ?? selectedDoc?.label ?? activeDocType ?? 'Превью шаблона',
      format: useDocxPreview || (defaultCategory === 'legal' && resolvedTemplateId) ? 'docx' : previewFormat,
      text: previewText,
      templateId: resolvedTemplateId || undefined,
      tenantId: tenantId ?? undefined,
      fields: displayFields,
      docType: activeDocType || undefined,
      category: defaultCategory ?? selectedDoc?.category ?? null,
    })
  }, [previewText, previewFormat, activeDocType, selectedDoc, selectedTemplate.data?.title, defaultCategory, openTemplatePreview, closeTemplatePreview, resolvedTemplateId, tenantId, displayFields, previewInSidebar, embedded])

  useEffect(() => {
    if (!previewInSidebar && !embedded) return () => {}
    return () => closeTemplatePreview()
  }, [closeTemplatePreview, previewInSidebar, embedded])

  const generateMutation = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new ApiError('Select a tenant first', 400)
      if (!activeDocType) throw new ApiError('Select a document type', 400)
      await closeOnlyOfficeAndWaitForSave()
      return api.generateDocument({
        tenant_id: tenantId,
        doc_type: activeDocType,
        fields_json: displayFields,
        filename: filename.trim() || undefined,
        task_id: taskId || undefined,
        output_format: (outputFormat || selectedTask?.default_format) ?? 'docx',
        template_id: resolvedTemplateId || undefined,
        uploaded_by: getExecutorName(),
        onlyoffice_draft_id: contractDraft.draftId ?? undefined,
      })
    },
    onSuccess: (response) => onSuccess?.(response),
  })

  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new ApiError('Select a tenant first', 400)
      if (!activeDocType) throw new ApiError('Select a document type', 400)
      await closeOnlyOfficeAndWaitForSave()
      const onlyofficeDraftId = contractDraft.draftId ?? undefined
      if (!savedDocumentId) {
        const created = await api.generateDocument({
          tenant_id: tenantId,
          doc_type: activeDocType,
          fields_json: displayFields,
          filename: filename.trim() || undefined,
          task_id: taskId || undefined,
          output_format: 'docx',
          template_id: resolvedTemplateId || undefined,
          uploaded_by: getExecutorName(),
          onlyoffice_draft_id: onlyofficeDraftId,
          save_as_draft: true,
        })
        setSavedDocumentId(created.id)
        return saveDocumentDraft(created.id, displayFields, {
          onlyoffice_draft_id: onlyofficeDraftId,
          preserve_word: true,
        })
      }
      return saveDocumentDraft(savedDocumentId, displayFields, {
        onlyoffice_draft_id: onlyofficeDraftId,
        preserve_word: true,
      })
    },
    onSuccess: async (data) => {
      const docId = String(data.document_id)
      const savedFields = (data.fields_json && Object.keys(data.fields_json).length > 0)
        ? (data.fields_json as Record<string, unknown>)
        : displayFields
      setSavedDocumentId((prev) => prev ?? docId)
      setFields(savedFields)
      setDraftSaveState('saved')
      queryClient.setQueryData(['document-extraction', docId], (prev: { fields_json?: Record<string, unknown> } | undefined) => (
        prev ? { ...prev, fields_json: savedFields } : { fields_json: savedFields }
      ))
      await queryClient.prefetchQuery({
        queryKey: ['document-extraction', docId],
        queryFn: () => api.getDocumentExtraction(docId),
      })
      openPreview({
        documentId: docId,
        filename: filename.trim() || `${activeDocType || 'contract'}.docx`,
        status: 'draft',
        category: defaultCategory ?? selectedDoc?.category ?? 'legal',
      })
      onDraftSaved?.(docId)
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
      queryClient.invalidateQueries({ queryKey: ['summary'] })
      queryClient.invalidateQueries({ queryKey: ['document', docId] })
    },
    onError: () => setDraftSaveState('error'),
  })

  useEffect(() => {
    setDraftSaveState('idle')
  }, [displayFields, fieldsKey, savedDocumentId])

  const score = completeness.data?.required_score_pct ?? 0
  const canGenerate = !!tenantId && !!activeDocType && !!datasetId

  const handleFieldsChange = useCallback((next: Record<string, unknown>) => {
    const prevDocType = resolveContractDocType(getFieldValue(fields, 'admin.document_type') ?? fields.doc_type)
    const picked = resolveContractDocType(getFieldValue(next, 'admin.document_type') ?? next.doc_type)
    let updated = next
    if (picked && picked !== prevDocType) {
      updated = applyDocTypeToFields(updated, picked, { minimal: useMinimalFields, tenant })
    } else if (picked) {
      updated = { ...updated, doc_type: picked }
      if (TRADE_DOC_TYPES.has(picked)) {
        updated = { ...updated, contract_subtype: picked.replace('_contract', '') }
      }
    }
    setFields(updated)
  }, [fields, useMinimalFields])


  const pinnedSummary = wizardPinned ? (
    <div className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-xs font-medium text-slate-700">
        {contractDocTypeLabel(activeDocType ?? defaultDocType ?? '')}
        {selectedTemplate.data?.title ? ` · ${selectedTemplate.data.title}` : ''}
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
        Заполните поля справа или правьте текст слева в Word.
      </p>
    </div>
  ) : null

  const templateInfoBar = embedded && activeDocType && !wizardPinned && !externalToolbar ? (
    <div className="shrink-0 rounded-md border border-blue-100 bg-blue-50 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-blue-900">Шаблон:</span>
        {matchingTemplates.length > 1 ? (
          <Select
            value={resolvedTemplateId}
            onChange={(e) => setSelectedTemplateOverride(e.target.value)}
            options={matchingTemplates.map((t) => ({
              value: t.id,
              label: `${t.title}${t.template_format === 'docx' ? ' (Word)' : ''}`,
            }))}
            compact
            className="min-w-[180px] flex-1 h-8 px-2 text-xs"
          />
        ) : (
          <span className="text-xs text-blue-800">
            {selectedTemplate.data?.title ?? (resolvedTemplateId ? 'Загрузка…' : 'Не найден — создайте в разделе шаблонов')}
          </span>
        )}
        {selectedTemplate.data?.template_format === 'docx' && (
          <Badge className="bg-blue-100 text-blue-800">Word</Badge>
        )}
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-blue-700/90">
        Заполните поля справа или правьте текст слева в Word. «Сохранить черновик» сохраняет договор без отправки на согласование.
      </p>
    </div>
  ) : null

  const fieldsForm = dataset.isLoading ? (
    <p className="text-sm text-slate-500">Загрузка полей…</p>
  ) : dataset.data ? (
    <DatasetFieldsForm
      sections={dataset.data.sections}
      fields={displayFields}
      onChange={handleFieldsChange}
      readOnly={draftSaveState === 'saved'}
      compact={embedded || useCardLayout}
      datasetId={datasetId}
      cardMode={fieldsCardMode}
      cardTitle={CONTRACT_TEMPLATE_OPTIONS.find((o) => o.value === activeDocType)?.label ?? layoutTitle(datasetId)}
      showCardShell={false}
      useCardLayout={useCardLayout}
      showWordPlaceholders={showWordPlaceholders}
      highlightMissingPaths={missingRequiredPaths}
      showDocumentBinding={defaultCategory === 'legal'}
      documentId={savedDocumentId}
    />
  ) : null

  const docTypeSelect = (
    <Select
      label={embedded ? 'Тип договора' : 'Тип документа'}
      value={embedded ? (activeDocType ?? '') : docType}
      onChange={(e) => {
        if (draftSaveState === 'saved') return
        const next = e.target.value
        setDocType(next)
        setFields((prev) => applyDocTypeToFields(prev, next, { minimal: useMinimalFields, tenant, company: companyProfile }))
      }}
      disabled={draftSaveState === 'saved' || !taskId || typeOptions.length === 0}
      placeholder="Выберите тип…"
      options={typeOptions}
      compact={embedded}
      className={embedded ? 'h-8 px-2 text-xs' : undefined}
    />
  )

  const completenessBar = datasetId ? (
    <div className={cn('flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2', embedded && 'mb-2 py-1.5')}>
      <span className="text-xs font-medium text-slate-600">Обязательные поля</span>
      <div className="flex items-center gap-2">
        <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200">
          <div className={cn('h-full rounded-full transition-all', score >= 100 ? 'bg-emerald-500' : score >= 50 ? 'bg-amber-500' : 'bg-red-400')} style={{ width: `${Math.min(score, 100)}%` }} />
        </div>
        <span className="text-xs font-semibold tabular-nums text-slate-700">{Math.round(score)}%</span>
      </div>
    </div>
  ) : null

  const isTradeContract = Boolean(activeDocType && TRADE_DOC_TYPES.has(activeDocType))

  const counterpartyPicker = isTradeContract && datasetId ? (
    <div className={cn('rounded-lg border border-slate-200 bg-white px-3 py-2.5', embedded && 'shrink-0')}>
      <ContractCounterpartyPicker
        fields={displayFields}
        onChange={handleFieldsChange}
        readOnly={draftSaveState === 'saved'}
        compact={embedded}
      />
    </div>
  ) : null

  const legalDraftSaveActions = datasetId && defaultCategory === 'legal' ? (
    <>
      {draftSaveState === 'saved' && savedDocumentId && !externalToolbar ? (
        <Button
          size={embedded ? 'sm' : 'md'}
          variant="primary"
          className="h-8"
          onClick={() => navigate(`/documents/${savedDocumentId}?edit=1`)}
        >
          <Pencil className="h-4 w-4" /> Редактировать черновик
        </Button>
      ) : (
        <Button
          size={embedded ? 'sm' : 'md'}
          variant="outline"
          className="h-8 min-w-[9.5rem]"
          onClick={() => saveDraftMutation.mutate()}
          loading={saveDraftMutation.isPending}
          disabled={!canGenerate || saveDraftMutation.isPending || draftSaveState === 'saved'}
        >
          <Save className="h-4 w-4" /> Сохранить черновик
        </Button>
      )}
      {!externalToolbar && draftSaveState === 'saved' && (
        <span className="text-xs text-emerald-700">
          Черновик сохранён{savedDocumentId ? ` (${savedDocumentId.slice(0, 8)}…)` : ''}
        </span>
      )}
      {!externalToolbar && draftSaveState === 'error' && (
        <span className="text-xs text-red-600">
          {saveDraftMutation.error instanceof Error ? saveDraftMutation.error.message : 'Не удалось сохранить черновик'}
        </span>
      )}
    </>
  ) : null

  const onActionsChangeRef = useRef(onActionsChange)
  onActionsChangeRef.current = onActionsChange

  useEffect(() => {
    const notify = onActionsChangeRef.current
    if (!embedded || !externalToolbar || !notify) return
    if (!datasetId || defaultCategory !== 'legal') {
      notify(null)
      return
    }
    const saveState: DocumentFieldsActions['saveState'] = saveDraftMutation.isPending
      ? 'saving'
      : draftSaveState === 'saved'
        ? 'saved'
        : draftSaveState === 'error'
          ? 'error'
          : 'idle'
    notify({
      canSave: canGenerate && draftSaveState !== 'saved',
      editingMode: true,
      showApprove: false,
      approveReady: false,
      canReject: false,
      canRiskCheck: false,
      pending: saveDraftMutation.isPending,
      processing: false,
      saveState,
      saving: saveDraftMutation.isPending,
      approving: false,
      onSave: () => saveDraftMutation.mutate(),
      onApprove: () => {},
      onReject: () => {},
      onRiskCheck: () => {},
    })
  }, [
    embedded,
    externalToolbar,
    datasetId,
    defaultCategory,
    canGenerate,
    draftSaveState,
    saveDraftMutation.isPending,
    saveDraftMutation,
  ])

  useEffect(() => () => onActionsChangeRef.current?.(null), [])

  const showEmbeddedFooter = !(embedded && defaultCategory === 'legal')

  const footerActions = datasetId && showEmbeddedFooter ? (
    <div className={cn('space-y-2', embedded && 'shrink-0 border-t border-slate-100 pt-2')}>
      <div className={cn('grid gap-2', embedded ? 'grid-cols-1 sm:grid-cols-2' : 'sm:grid-cols-2')}>
        <Select label="Формат" value={outputFormat} onChange={(e) => setOutputFormat(e.target.value)} options={formatOptions.length ? formatOptions : [{ value: 'docx', label: 'Word (.docx)' }, { value: 'pdf', label: 'PDF' }]} />
        <Input label="Имя файла" value={filename} onChange={(e) => setFilename(e.target.value)} placeholder="авто из полей" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!embedded && legalDraftSaveActions}
        {defaultCategory !== 'legal' && (
          <Button size={embedded ? 'sm' : 'md'} className="h-8" onClick={() => generateMutation.mutate()} loading={generateMutation.isPending} disabled={!canGenerate || generateMutation.isPending}>
            <Sparkles className="h-4 w-4" /> Создать документ
          </Button>
        )}
        {!isTradeContract && activeDocType && DEMO_FIELDS[activeDocType] && defaultCategory !== 'legal' && (
          <Button size={embedded ? 'sm' : 'md'} variant="outline" className="h-8" onClick={() => setFields(DEMO_FIELDS[activeDocType])}>Демо-данные</Button>
        )}
      </div>
      {!embedded && draftSaveState === 'saved' && defaultCategory === 'legal' && (
        <p className="text-xs text-emerald-700">
          Черновик сохранён{savedDocumentId ? ` (документ ${savedDocumentId.slice(0, 8)}…)` : ''}. Продолжайте редактирование или откройте договор в реестре.
        </p>
      )}
      {!embedded && draftSaveState === 'error' && defaultCategory === 'legal' && (
        <p className="text-xs text-red-600">
          {saveDraftMutation.error instanceof Error ? saveDraftMutation.error.message : 'Не удалось сохранить черновик'}
        </p>
      )}
      {generateMutation.isError && (
        <p className="text-sm text-red-600">{generateMutation.error instanceof Error ? generateMutation.error.message : 'Ошибка'}</p>
      )}
    </div>
  ) : null


  if (catalog.isLoading || allDocTypes.isLoading) return <p className="text-sm text-slate-500">Загрузка задач...</p>

  if (catalog.isError || allDocTypes.isError) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <AlertCircle className="h-5 w-5 shrink-0" />
        Не удалось загрузить каталог задач. Перезапустите API-сервер и обновите страницу.
      </div>
    )
  }

  if (embedded) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        {!tenantId && (
          <div className="flex shrink-0 items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Выберите организацию в верхней панели.
          </div>
        )}
        {!defaultCategory && (
          <div className="shrink-0">
            <Select label="Задача" value={taskId} onChange={(e) => setTaskId(e.target.value)} placeholder="Задача…" options={taskOptions} compact className="h-8 px-2 text-xs" />
          </div>
        )}
        {!wizardPinned && <div className="shrink-0">{docTypeSelect}</div>}
        {pinnedSummary}
        {templateInfoBar}
        {!activeDocType && !wizardPinned && (
          <div className="shrink-0 rounded-md border border-amber-100 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            Выберите тип договора выше — слева появится превью шаблона.
          </div>
        )}
        {counterpartyPicker}
        {completenessBar}
        {embedded && legalDraftSaveActions && !externalToolbar && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
            {legalDraftSaveActions}
          </div>
        )}
        <div className="erp-scroll min-h-0 flex-1 overflow-y-auto">{fieldsForm}</div>
        {footerActions}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {!tenantId && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle className="h-5 w-5 shrink-0" />
          Выберите tenant в верхней панели.
        </div>
      )}
      {tenant && (<div className="flex items-center gap-2 text-sm text-slate-600"><span>Создание для</span><Badge>{tenant.name}</Badge></div>)}
      <div className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4 sm:grid-cols-2">
        {defaultCategory ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-600">Категория</span>
            <Badge>{documentCategories.find((c) => c.id === defaultCategory)?.label ?? defaultCategory}</Badge>
          </div>
        ) : (
          <Select label="Задача" value={taskId} onChange={(e) => setTaskId(e.target.value)} placeholder="Что вы хотите сделать?" options={taskOptions} />
        )}
        {docTypeSelect}
      </div>
      {selectedTask?.description_ru && <p className="text-xs text-slate-500">{selectedTask.description_ru}</p>}
      <div className="space-y-4">
        {datasetId && (
          <>
            {counterpartyPicker}
            {completenessBar}
            {fieldsForm}
            {footerActions}
          </>
        )}
      </div>
    </div>
  )
}
