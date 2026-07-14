import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { contractDocTypeLabel, resolveContractDocType } from '@/lib/fieldSelectOptions'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, DOCUMENT_PROCESSING_STATUSES, EDITABLE_DOCUMENT_STATUSES } from '@/lib/api'
import { saveDocumentDraft } from '@/lib/saveDocumentDraft'
import { DatasetFieldsForm } from '@/components/documents/DatasetFieldsForm'
import { normalizeContractFields } from '@/lib/normalizeContractFields'
import { applyTenantAsSeller } from '@/lib/applyTenantToContractFields'
import { useOurCompany } from '@/hooks/useOurCompany'
import { isFieldsMostlyEmpty } from '@/lib/defaultDataset'
import { fieldsToConstructorAnswers, resolveConstructorId } from '@/lib/constructorFieldSync'
import { validateConstructorAnswers } from '@/lib/constructorVisibility'
import { DocumentBindingFields } from '@/components/documents/DocumentBindingFields'
import { ConstructorDocumentFields } from '@/components/documents/ConstructorDocumentFields'
import { useContractFieldsPresentation } from '@/hooks/useContractFieldsPresentation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { Check, ClipboardList, Loader2, Pencil, Save, ScanLine, ShieldAlert, Sparkles, X } from 'lucide-react'

const EMPTY_FIELDS: Record<string, unknown> = {}

export interface DocumentFieldsActions {
  canSave: boolean
  showApprove: boolean
  approveReady: boolean
  canReject: boolean
  canRiskCheck: boolean
  pending: boolean
  processing: boolean
  editingMode: boolean
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  saving: boolean
  approving: boolean
  riskChecking?: boolean
  approveDisabledReason?: string
  onSave: () => void
  onEditDraft?: () => void
  onApprove: () => void
  onReject: () => void
  onRiskCheck: () => void
}

export function DocumentReviewActionButtons({
  actions,
  actionsRef,
  compactLabels = false,
  saving = false,
  approving = false,
  riskChecking = false,
}: {
  actions: DocumentFieldsActions
  actionsRef?: RefObject<DocumentFieldsActions | null>
  compactLabels?: boolean
  saving?: boolean
  approving?: boolean
  riskChecking?: boolean
}) {
  const live = () => actionsRef?.current ?? actions
  const disabled = actions.processing || actions.pending

  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.canSave && actions.editingMode ? (
        <Button
          variant="outline"
          size="sm"
          className="h-8 min-w-[9.5rem]"
          onClick={() => live().onSave()}
          loading={saving}
          disabled={saving || actions.processing}
          title="Сохранить черновик на сервере"
        >
          <Save className="h-4 w-4" />
          {compactLabels ? 'Сохранить' : 'Сохранить черновик'}
        </Button>
      ) : !actions.editingMode ? (
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          onClick={() => live().onEditDraft?.()}
          title="Редактировать поля и текст договора"
        >
          <Pencil className="h-4 w-4" />
          Редактировать
        </Button>
      ) : null}
      {actions.showApprove && !actions.editingMode && (
        <Button
          variant="primary"
          size="sm"
          className="h-8"
          onClick={() => live().onApprove()}
          loading={approving}
          disabled={disabled || !actions.approveReady}
          title={actions.approveDisabledReason}
        >
          <Check className="h-4 w-4" />
          {compactLabels ? 'На согласование' : 'Отправить на согласование'}
        </Button>
      )}
      {actions.editingMode && actions.canReject && (
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          onClick={() => live().onReject()}
          disabled={disabled}
        >
          <X className="h-4 w-4" /> Отклонить
        </Button>
      )}
      {actions.editingMode && actions.canRiskCheck && (
        <Button
          variant="outline"
          size="sm"
          className="h-8"
          onClick={() => live().onRiskCheck()}
          loading={riskChecking}
          disabled={disabled || riskChecking}
        >
          <ShieldAlert className="h-4 w-4" /> Нормоконтроль
        </Button>
      )}
    </div>
  )
}

interface DocumentFieldsPanelProps {
  documentId: string | null
  category?: string | null
  documentStatus?: string | null
  compact?: boolean
  fill?: boolean
  bare?: boolean
  hideHeader?: boolean
  cardTitle?: string | null
  cardSubtitle?: string | null
  onApproved?: () => void
  onRejected?: () => void
  autoRunAutofill?: boolean
  hintDocType?: string | null
  forceEdit?: boolean
  /** When false, fields and actions are view-only until user enters edit mode. */
  editingMode?: boolean
  actionsPlacement?: 'footer' | 'header'
  onActionsChange?: (actions: DocumentFieldsActions | null) => void
  onFieldsChange?: (fields: Record<string, unknown>) => void
  onDraftSaved?: () => void | Promise<void>
  onBeforeSaveDraft?: () => void | Promise<void>
  onEditDraft?: () => void
  /** Do not regenerate Word from template (keeps OnlyOffice track changes). */
  preserveWordOnSave?: boolean
  /** Pause Word regen after manual OnlyOffice edits until user applies fields. */
  pauseWordRegen?: boolean
  /** Called after autosave when Word was regenerated from fields. */
  onDraftAutosaved?: () => void | Promise<void>
}

function FallbackFieldsEditor({
  fields,
  onChange,
  readOnly,
}: {
  fields: Record<string, unknown>
  onChange: (fields: Record<string, unknown>) => void
  readOnly: boolean
}) {
  const entries = useMemo(
    () => Object.entries(fields).filter(([k]) => !k.startsWith('_')),
    [fields],
  )

  if (!entries.length) {
    return <p className="text-sm text-slate-400">Нет полей для редактирования</p>
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {entries.map(([key, value]) => (
        <div key={key} className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2">
          <p className="font-mono text-[10px] uppercase text-slate-500">{key}</p>
          {readOnly ? (
            <p className="mt-0.5 text-sm text-slate-800">
              {typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—')}
            </p>
          ) : typeof value === 'object' && value !== null ? (
            <textarea
              className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              rows={3}
              value={JSON.stringify(value, null, 2)}
              onChange={(e) => {
                try {
                  onChange({ ...fields, [key]: JSON.parse(e.target.value) })
                } catch {
                  // allow invalid JSON while typing
                }
              }}
            />
          ) : (
            <input
              className="mt-1 h-8 w-full rounded border border-slate-200 bg-white px-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              value={String(value ?? '')}
              onChange={(e) => onChange({ ...fields, [key]: e.target.value })}
            />
          )}
        </div>
      ))}
    </div>
  )
}

export function DocumentFieldsPanel({
  documentId,
  category,
  documentStatus,
  compact = false,
  fill = false,
  bare = false,
  hideHeader = false,
  cardTitle,
  cardSubtitle,
  onApproved,
  onRejected,
  autoRunAutofill = false,
  hintDocType,
  forceEdit = false,
  editingMode = true,
  actionsPlacement = 'footer',
  onActionsChange,
  onFieldsChange,
  onDraftSaved,
  onBeforeSaveDraft,
  onEditDraft,
  preserveWordOnSave = false,
  pauseWordRegen = false,
  onDraftAutosaved,
}: DocumentFieldsPanelProps) {
  const queryClient = useQueryClient()
  const { tenant, profile: companyProfile } = useOurCompany()
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string | null>(null)
  const [approvedRecordId, setApprovedRecordId] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSavedJsonRef = useRef('')
  const onBeforeSaveDraftRef = useRef(onBeforeSaveDraft)
  onBeforeSaveDraftRef.current = onBeforeSaveDraft

  const document = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api.getDocument(documentId!),
    enabled: !!documentId,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      if (status && DOCUMENT_PROCESSING_STATUSES.has(status)) return 800
      return false
    },
  })

  const liveStatus = document.data?.status ?? documentStatus
  const isDraftStatus = (liveStatus ?? '').toLowerCase() === 'draft'
  const isDraft = EDITABLE_DOCUMENT_STATUSES.has(liveStatus ?? '')
  const isPendingReview = isDraft
  const processing = DOCUMENT_PROCESSING_STATUSES.has(liveStatus ?? '')

  const extraction = useQuery({
    queryKey: ['document-extraction', documentId],
    queryFn: () => api.getDocumentExtraction(documentId!),
    enabled: !!documentId,
    retry: (count, err) => (err as { status?: number }).status === 404 && count < 120,
    refetchInterval: (query) => {
      if (processing) return 800
      if (query.state.error && (query.state.error as { status?: number }).status === 404) return 800
      return false
    },
  })

  const syncedFieldsRef = useRef<unknown>(null)

  useEffect(() => {
    setError(null)
    const cached = queryClient.getQueryData<{ fields_json?: Record<string, unknown> }>([
      'document-extraction',
      documentId,
    ])
    const cachedFields = cached?.fields_json
    if (cachedFields && Object.keys(cachedFields).length > 0) {
      const withTenant = applyTenantAsSeller(cachedFields, tenant, companyProfile)
      const json = JSON.stringify(withTenant)
      syncedFieldsRef.current = json
      lastSavedJsonRef.current = json
      setDraft(withTenant)
    } else {
      setDraft({})
      syncedFieldsRef.current = null
      lastSavedJsonRef.current = ''
    }
  }, [documentId, queryClient, tenant, companyProfile])

  useEffect(() => {
    const nextFields = extraction.data?.fields_json
    if (!nextFields || typeof nextFields !== 'object') return
    const nextJson = JSON.stringify(nextFields)
    if (syncedFieldsRef.current === nextJson) return
    const draftJson = JSON.stringify(draft)
    if (
      Object.keys(draft).length > 0
      && draftJson !== lastSavedJsonRef.current
      && draftJson !== '{}'
    ) {
      return
    }
    syncedFieldsRef.current = nextJson
    const withTenant = applyTenantAsSeller(nextFields as Record<string, unknown>, tenant, companyProfile)
    setDraft(withTenant)
    lastSavedJsonRef.current = JSON.stringify(withTenant)
  }, [extraction.data?.fields_json, documentId, tenant, companyProfile, draft])

  const extractedFields = extraction.data?.fields_json ?? EMPTY_FIELDS
  const rawFields = useMemo(
    () => (Object.keys(draft).length > 0 ? draft : extractedFields),
    [draft, extractedFields],
  )
  const fields = useMemo(() => normalizeContractFields(rawFields), [rawFields])
  const fieldsKey = useMemo(() => JSON.stringify(fields), [fields])

  useEffect(() => {
    onFieldsChange?.(fields)
  }, [fields, onFieldsChange])
  const docType = typeof fields.doc_type === 'string' ? fields.doc_type : null
  const adminBlock = fields.admin
  const adminDocType = adminBlock && typeof adminBlock === 'object' && !Array.isArray(adminBlock)
    ? (adminBlock as Record<string, unknown>).document_type
    : null
  const extractedDocType = resolveContractDocType(docType ?? adminDocType)
  const wizardTypeMismatch = Boolean(
    hintDocType && extractedDocType && hintDocType !== extractedDocType,
  )
  const resolvedCategory = category ?? document.data?.category
  const extractionDatasetId = extraction.data?.dataset_id
    ?? (typeof fields._dataset_id === 'string' ? fields._dataset_id : null)
  const fieldsPresentation = useContractFieldsPresentation({
    fields,
    category: resolvedCategory,
    hintDocType,
    extractionDatasetId,
    tenantId: tenant?.id ?? null,
  })
  const effectiveHintDocType = fieldsPresentation.effectiveHintDocType
  const resolvedDatasetIdEarly = fieldsPresentation.datasetId
  const fieldsCardMode = fieldsPresentation.cardMode
  const showWordPlaceholders = fieldsPresentation.showWordPlaceholders

  const constructorId = useMemo(
    () => resolveConstructorId(fields, effectiveHintDocType),
    [fields, effectiveHintDocType],
  )
  const useConstructorFieldsOnly = Boolean(constructorId)

  const constructorSpec = useQuery({
    queryKey: ['legal-constructor', constructorId],
    queryFn: () => api.getLegalConstructor(constructorId!),
    enabled: !!constructorId,
    staleTime: 60_000,
  })

  const dataset = useQuery({
    queryKey: ['dataset', resolvedDatasetIdEarly],
    queryFn: () => api.getDataset(resolvedDatasetIdEarly!),
    enabled: !!resolvedDatasetIdEarly && !useConstructorFieldsOnly,
  })

  const completeness = useQuery({
    queryKey: ['completeness', resolvedDatasetIdEarly, documentId, fieldsKey],
    queryFn: () => api.computeCompleteness(resolvedDatasetIdEarly!, fields),
    enabled: !!resolvedDatasetIdEarly && !useConstructorFieldsOnly && !processing && (!!extraction.data || fieldsKey !== '{}'),
    staleTime: 5_000,
  })

  const approveMutation = useMutation({
    mutationFn: () =>
      api.submitReview(documentId!, {
        action: 'approve',
        fields_json: Object.keys(draft).length > 0 ? draft : extractedFields,
        actor: 'user',
      }),
    onSuccess: (result) => {
      setError(null)
      queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document-related', documentId] })
      queryClient.invalidateQueries({ queryKey: ['completeness', resolvedDatasetIdEarly] })
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['review-queue'] })
      queryClient.invalidateQueries({ queryKey: ['review-queue-count'] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
      queryClient.invalidateQueries({ queryKey: ['summary'] })
      onApproved?.()
      if (result?.record_type === 'legal_trade_contract' && result.record_id) {
        setApprovedRecordId(result.record_id)
      }
    },
    onError: (err: Error) => setError(err.message),
  })

  const rejectMutation = useMutation({
    mutationFn: () =>
      api.submitReview(documentId!, { action: 'reject', actor: 'user' }),
    onSuccess: () => {
      setError(null)
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['review-queue'] })
      queryClient.invalidateQueries({ queryKey: ['review-queue-count'] })
      onRejected?.()
    },
    onError: (err: Error) => setError(err.message),
  })

  const [riskReport, setRiskReport] = useState<Record<string, unknown> | null>(null)

  const saveDraftMutation = useMutation({
    mutationFn: async ({ payload, flushWord }: { payload: Record<string, unknown>; flushWord?: boolean }) => {
      if (flushWord) await onBeforeSaveDraftRef.current?.()
      const preserveWord = preserveWordOnSave || pauseWordRegen
      return saveDocumentDraft(documentId!, payload, { preserve_word: preserveWord })
    },
    onSuccess: async (data, { payload, flushWord }) => {
      const savedFields = (data.fields_json && Object.keys(data.fields_json).length > 0)
        ? (data.fields_json as Record<string, unknown>)
        : payload
      const savedJson = JSON.stringify(savedFields)
      lastSavedJsonRef.current = savedJson
      syncedFieldsRef.current = savedJson
      setDraft(savedFields)
      queryClient.setQueryData(['document-extraction', documentId], (prev: { fields_json?: Record<string, unknown> } | undefined) => (
        prev ? { ...prev, fields_json: savedFields } : { fields_json: savedFields }
      ))
      setSaveState('saved')
      setError(null)
      const preserveWord = preserveWordOnSave || pauseWordRegen
      const isLegalDocx = document.data?.category === 'legal'
        && document.data.filename?.toLowerCase().endsWith('.docx')
      if (!preserveWord && isLegalDocx) {
        await queryClient.refetchQueries({ queryKey: ['document', documentId] })
        if (flushWord) {
          await onDraftSaved?.()
        } else {
          await onDraftAutosaved?.()
        }
      } else if (flushWord) {
        await queryClient.refetchQueries({ queryKey: ['document', documentId] })
        await onDraftSaved?.()
      }
      queryClient.setQueryData(['document', documentId], (prev: { status?: string } | undefined) =>
        prev ? { ...prev, status: data.status } : prev,
      )
      queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document-related', documentId] })
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
    },
    onError: (err: Error) => {
      setSaveState('error')
      setError(err.message)
    },
  })

  const riskCheckMutation = useMutation({
    mutationFn: () => api.runLegalRiskCheck(documentId!),
    onSuccess: (data) => setRiskReport(data),
    onError: (err: Error) => setError(err.message),
  })

  const autofillMutation = useMutation({
    mutationFn: () => api.autofillDocument(documentId!, hintDocType ?? undefined),
    onSuccess: (data) => {
      setDraft(data.fields_json)
      setError(null)
      queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
      queryClient.invalidateQueries({ queryKey: ['completeness', resolvedDatasetIdEarly] })
      queryClient.invalidateQueries({ queryKey: ['documents'] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
    },
    onError: (err: Error) => setError(err.message),
  })

  const autoRunRef = useRef(false)
  useEffect(() => {
    if (!autoRunAutofill || !editingMode || autoRunRef.current || !documentId || isDraftStatus) return
    const timer = window.setTimeout(() => {
      if (autoRunRef.current) return
      autoRunRef.current = true
      autofillMutation.mutate()
    }, processing ? 1200 : 0)
    return () => window.clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when autofill=1
  }, [autoRunAutofill, editingMode, documentId, processing, isDraftStatus])

  useEffect(() => {
    if (isDraft && !processing) {
      queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
    }
  }, [liveStatus, processing, documentId, queryClient, isDraft])

  const missingRequiredPaths = useMemo(
    () => new Set(completeness.data?.missing_required?.map((m) => m.path) ?? []),
    [completeness.data],
  )
  const executorPath = 'admin.responsible_person'
  const executorReadOnly = useMemo(() => {
    const admin = fields.admin
    const name = admin && typeof admin === 'object' && !Array.isArray(admin)
      ? (admin as Record<string, unknown>).responsible_person
      : null
    return !!String(name ?? '').trim() ? new Set([executorPath]) : undefined
  }, [fields])

  const constructorAnswers = useMemo(
    () => (constructorSpec.data ? fieldsToConstructorAnswers(fields, constructorSpec.data) : {}),
    [fields, constructorSpec.data],
  )
  const constructorComplete = useMemo(
    () => !constructorSpec.data || validateConstructorAnswers(constructorSpec.data, constructorAnswers).length === 0,
    [constructorSpec.data, constructorAnswers],
  )
  const canApprove = useConstructorFieldsOnly
    ? constructorComplete
    : completeness.data?.is_complete === true

  if (!documentId) return null

  const loadingMessage = processing
    ? 'Выполняется OCR и извлечение полей…'
    : 'Загрузка извлечённых полей…'
  const emptyMessage = processing
    ? 'Выполняется OCR и извлечение полей…'
    : 'Для этого документа нет извлечённых полей.'

  const extractionMissing = extraction.isError || !extraction.data
  const resolvedDatasetId = resolvedDatasetIdEarly
  const fieldsMostlyEmpty = isFieldsMostlyEmpty(fields)
  const canEditFields = editingMode && (forceEdit || isDraft || fieldsMostlyEmpty || Boolean(fields._generated))
  const showAutofillButton = editingMode && !isDraftStatus && (bare || fieldsMostlyEmpty)

  const isInitialLoading = useConstructorFieldsOnly
    ? constructorSpec.isLoading
    : (extraction.isLoading && !processing) || (processing && extractionMissing && !extraction.isError)

  const score = completeness.data?.required_score_pct
  const pending = approveMutation.isPending || rejectMutation.isPending || autofillMutation.isPending || saveDraftMutation.isPending
  const useCardLayout = fieldsPresentation.useCardLayout
  const showCardShell = useCardLayout && !bare
  const resolvedCardTitle = cardTitle ?? undefined
  const resolvedCardSubtitle = cardSubtitle ?? document.data?.filename
  const showPanelHeader = !hideHeader && !(bare && showCardShell)

  const autofillToolbar = showAutofillButton ? (
    <div className={cn('mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5', compact && 'mb-2')}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">Поля документа</p>
        <p className="text-xs text-slate-500">
          {processing ? 'Идёт распознавание файла…' : fieldsMostlyEmpty ? 'Запустите автозаполнение из PDF' : 'Проверьте и отредактируйте значения'}
        </p>
      </div>
      <Button
        variant="primary"
        size="sm"
        onClick={() => autofillMutation.mutate()}
        loading={autofillMutation.isPending}
        disabled={pending || autofillMutation.isPending}
        title="Распознать PDF и заполнить поля"
      >
        {processing ? <ScanLine className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
        {processing ? 'OCR…' : 'Автозаполнение'}
      </Button>
    </div>
  ) : null

  const draftRef = useRef(draft)
  const extractedFieldsRef = useRef(extractedFields)
  draftRef.current = draft
  extractedFieldsRef.current = extractedFields


  useEffect(() => {
    if (!canEditFields || !isDraft || processing || saveDraftMutation.isPending) return
    const payload = Object.keys(draft).length > 0 ? draft : extractedFields
    if (Object.keys(payload).length === 0) return
    const json = JSON.stringify(payload)
    if (json === lastSavedJsonRef.current) return
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      setSaveState('saving')
      saveDraftMutation.mutate({ payload })
    }, 2000)
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    }
  }, [
    fieldsKey,
    canEditFields,
    isDraft,
    processing,
    saveDraftMutation,
    draft,
    extractedFields,
  ])

  const handleSaveDraft = useCallback(() => {
    if (!documentId) return
    const payload = Object.keys(draftRef.current).length > 0 ? draftRef.current : extractedFieldsRef.current
    if (Object.keys(payload).length === 0 && !preserveWordOnSave) return
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    setSaveState('saving')
    saveDraftMutation.mutate({ payload, flushWord: true })
  }, [documentId, saveDraftMutation, preserveWordOnSave])

  const handleEditDraft = useCallback(() => {
    onEditDraft?.()
  }, [onEditDraft])

  useEffect(() => {
    if (saveState !== 'saved') return
    const payload = Object.keys(draft).length > 0 ? draft : extractedFields
    const json = JSON.stringify(payload)
    if (json !== lastSavedJsonRef.current) {
      setSaveState('idle')
    }
  }, [fieldsKey, draft, extractedFields, saveState])

  const handleApprove = useCallback(() => {
    approveMutation.mutate()
  }, [approveMutation])

  const handleReject = useCallback(() => {
    rejectMutation.mutate()
  }, [rejectMutation])

  const handleRiskCheck = useCallback(() => {
    riskCheckMutation.mutate()
  }, [riskCheckMutation])

  const onActionsChangeRef = useRef(onActionsChange)
  onActionsChangeRef.current = onActionsChange

  useEffect(() => {
    const notify = onActionsChangeRef.current
    if (!notify) return
    if (!isDraft && !canEditFields) {
      notify(null)
      return
    }
    notify({
      canSave: isDraft && !processing,
      editingMode,
      showApprove: isPendingReview,
      approveReady: canApprove,
      canReject: isPendingReview,
      canRiskCheck: isPendingReview && category === 'legal',
      pending,
      processing,
      saveState,
      saving: saveDraftMutation.isPending,
      approving: approveMutation.isPending,
      riskChecking: riskCheckMutation.isPending,
      approveDisabledReason: !canApprove ? 'Заполните все обязательные поля' : undefined,
      onSave: handleSaveDraft,
      onEditDraft: handleEditDraft,
      onApprove: handleApprove,
      onReject: handleReject,
      onRiskCheck: handleRiskCheck,
    })
  }, [
    isDraft,
    canEditFields,
    editingMode,
    isPendingReview,
    category,
    pending,
    processing,
    saveState,
    canApprove,
    handleSaveDraft,
    handleEditDraft,
    handleApprove,
    handleReject,
    handleRiskCheck,
    saveDraftMutation.isPending,
    approveMutation.isPending,
  ])

  useEffect(() => {
    return () => onActionsChangeRef.current?.(null)
  }, [])

  const panelBody = (
    <>
      {approvedRecordId && (
        <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Договор зарегистрирован в реестре.{' '}
          <Link to="/contracts" className="font-medium text-emerald-800 underline hover:text-emerald-950">
            Открыть реестр
          </Link>
        </div>
      )}
      {wizardTypeMismatch && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          При создании выбран тип «{contractDocTypeLabel(hintDocType!)}», а в документе распознан
          «{contractDocTypeLabel(extractedDocType)}». Проверьте поле «Тип договора» перед утверждением.
        </div>
      )}
      {autofillToolbar}

      {isInitialLoading && !dataset.data && (
        <p className="mb-3 text-sm text-slate-500">{loadingMessage}</p>
      )}

      {!useConstructorFieldsOnly && fieldsMostlyEmpty && !processing && !isPendingReview && editingMode && (
        <p className="mb-3 text-xs text-slate-500">{emptyMessage.replace('Для этого документа нет извлечённых полей.', 'Поля пустые — нажмите «Автозаполнение» для OCR и извлечения данных из файла.')}</p>
      )}

      {isPendingReview && !compact && !showCardShell && (
        <p className="mb-4 text-sm text-slate-600">
          {editingMode
            ? 'Заполните поля и отредактируйте текст слева. «Сохранить черновик» сохранит изменения на сервере.'
            : 'Режим просмотра. Нажмите «Редактировать черновик», чтобы изменить поля или текст.'}
        </p>
      )}

      {useConstructorFieldsOnly ? (
        constructorSpec.data ? (
          <>
            <ConstructorDocumentFields
              spec={constructorSpec.data}
              fields={fields}
              onChange={canEditFields ? setDraft : undefined}
              readOnly={!canEditFields}
              compact={compact}
            />
            {resolvedCategory === 'legal' && (
              <DocumentBindingFields
                fields={fields}
                onChange={canEditFields ? setDraft : undefined}
                readOnly={!canEditFields}
                documentId={documentId}
                compact={compact}
              />
            )}
          </>
        ) : constructorSpec.isError ? (
          <p className="text-sm text-red-600">Не удалось загрузить конструктор</p>
        ) : null
      ) : dataset.data ? (
        <DatasetFieldsForm
          sections={dataset.data.sections}
          fields={fields}
          onChange={canEditFields ? setDraft : undefined}
          readOnly={!canEditFields}
          compact={compact}
          datasetId={resolvedDatasetId}
          documentStatus={liveStatus}
          documentId={documentId}
          cardMode={fieldsCardMode}
          cardTitle={resolvedCardTitle}
          cardSubtitle={resolvedCardSubtitle}
          showCardShell={false}
          useCardLayout={useCardLayout}
          highlightMissingPaths={missingRequiredPaths}
          readOnlyPaths={executorReadOnly}
          showWordPlaceholders={showWordPlaceholders}
          showDocumentBinding={resolvedCategory === 'legal'}
        />
      ) : !isInitialLoading ? (
        <FallbackFieldsEditor
          fields={fields}
          onChange={setDraft}
          readOnly={!canEditFields}
        />
      ) : null}

      {riskReport && (
        <div className="mt-3 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
          Риск: <strong>{String(riskReport.risk_level)}</strong>
          {Array.isArray((riskReport.findings as unknown[])) && (riskReport.findings as Array<{ message?: string }>).map((f, i) => (
            <p key={i} className="mt-1 text-xs">{f.message}</p>
          ))}
        </div>
      )}
      {isDraft && saveState !== 'idle' && actionsPlacement === 'footer' && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
          {saveState === 'saving' && <><Loader2 className="h-3 w-3 animate-spin" /> Сохранение…</>}
          {saveState === 'saved' && 'Документ сохранён в статусе черновик'}
          {saveState === 'error' && <span className="text-red-600">Не удалось сохранить черновик</span>}
        </p>
      )}

      {!canApprove && useConstructorFieldsOnly && constructorSpec.data && isDraft && !processing && (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p className="font-medium">Для утверждения заполните анкету конструктора:</p>
          <ul className="mt-1 list-inside list-disc">
            {validateConstructorAnswers(constructorSpec.data, constructorAnswers).slice(0, 8).map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </div>
      )}

      {!canApprove && !useConstructorFieldsOnly && completeness.data && isDraft && !processing && (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p className="font-medium">Для утверждения заполните обязательные поля:</p>
          <ul className="mt-1 list-inside list-disc">
            {completeness.data.missing_required.slice(0, 8).map((m) => (
              <li key={m.path}>{m.label}</li>
            ))}
            {completeness.data.missing_required.length > 8 && (
              <li>…и ещё {completeness.data.missing_required.length - 8}</li>
            )}
          </ul>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {canEditFields && actionsPlacement === 'footer' && (
        <div className={cn('mt-4', !bare && 'border-t border-slate-100 pt-4')}>
          <DocumentReviewActionButtons
            actions={{
              canSave: isDraft && !processing,
              editingMode,
              showApprove: isPendingReview,
              approveReady: canApprove,
              canReject: isPendingReview,
              canRiskCheck: isPendingReview && category === 'legal',
              pending,
              processing,
              saveState,
              saving: saveDraftMutation.isPending,
              approving: approveMutation.isPending,
              riskChecking: riskCheckMutation.isPending,
              approveDisabledReason: !canApprove ? 'Заполните все обязательные поля' : undefined,
              onSave: handleSaveDraft,
              onEditDraft: handleEditDraft,
              onApprove: handleApprove,
              onReject: handleReject,
              onRiskCheck: handleRiskCheck,
            }}
            saving={saveDraftMutation.isPending}
            approving={approveMutation.isPending}
            riskChecking={riskCheckMutation.isPending}
          />
        </div>
      )}

    </>
  )

  if (bare) {
    return (
      <div className={cn('erp-scroll min-h-0', fill && 'flex h-full flex-1 flex-col overflow-y-auto')}>
        {showPanelHeader && !showAutofillButton && (
          <div className={cn('mb-3 flex flex-wrap items-center justify-between gap-2', compact ? 'pb-1' : 'pb-2')}>
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-slate-500" />
              <span className={cn('font-semibold text-slate-900', compact ? 'text-sm' : 'text-base')}>
                {isPendingReview ? 'Проверка полей' : 'Извлечённые поля'}
              </span>
              {isPendingReview && (
                <Badge status="draft">Черновик</Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {category && <Badge>{category}</Badge>}
              {docType && <Badge>{docType.replace(/_/g, ' ')}</Badge>}
              {extraction.data?.fields_json?._llm_assisted === true && (
                <Badge className="bg-violet-100 text-violet-800">С помощью ИИ</Badge>
              )}
              {score != null && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-bold',
                    score >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
                  )}
                >
                  {Math.round(score)}% заполнено
                </span>
              )}
            </div>
          </div>
        )}
        {panelBody}
      </div>
    )
  }

  return (
    <Card className={cn(fill && 'flex h-full min-h-0 flex-col overflow-hidden')}>
      {showPanelHeader && (
        <CardHeader className={cn('flex shrink-0 flex-row items-center justify-between gap-3', compact ? 'pb-2' : 'pb-3')}>
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-slate-500" />
            <CardTitle className={cn(compact ? 'text-sm' : 'text-base')}>
              {isPendingReview ? 'Проверка полей' : 'Извлечённые поля'}
            </CardTitle>
            {isPendingReview && (
              <Badge status="draft">Черновик</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {category && <Badge>{category}</Badge>}
            {docType && <Badge>{docType.replace(/_/g, ' ')}</Badge>}
            {extraction.data?.fields_json?._llm_assisted === true && (
              <Badge className="bg-violet-100 text-violet-800">С помощью ИИ</Badge>
            )}
            {score != null && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-bold',
                  score >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
                )}
              >
                {Math.round(score)}% заполнено
              </span>
            )}
          </div>
        </CardHeader>
      )}
      <CardContent className={cn(fill && 'erp-scroll min-h-0 flex-1 overflow-y-auto')}>
        {panelBody}
      </CardContent>
    </Card>
  )
}
