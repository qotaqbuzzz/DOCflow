import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  EDITABLE_DOCUMENT_STATUSES,
  REOPENABLE_DOCUMENT_STATUSES,
  downloadDocumentFile,
} from '@/lib/api'
import { isDocxFile } from '@/components/documents/DocumentSourcePreview'
import {
  DocumentFieldsPanel,
  DocumentReviewActionButtons,
  type DocumentFieldsActions,
} from '@/components/documents/DocumentFieldsPanel'
import { DocumentCommentsSection } from '@/components/documents/DocumentCommentsSection'
import { DocumentPageLayout } from '@/components/documents/DocumentPageLayout'
import { ContractDocumentPreview } from '@/components/contracts/ContractDocumentPreview'
import type { ContractDraftOnlyOfficeHandle } from '@/components/contracts/ContractDraftOnlyOfficePane'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { formatDate } from '@/lib/utils'
import { contractDocTypeFromRegistry, extractContractDocType } from '@/lib/contractDatasets'
import { normalizeDocumentId } from '@/hooks/useDocumentNavigation'
import { Download, Loader2 } from 'lucide-react'
import { WordSaveStatus } from '@/components/legal/WordSaveStatus'
import { WordFieldsSyncBanner } from '@/components/legal/WordFieldsSyncBanner'

export interface ContractWorkspaceProps {
  documentId: string
  contractId?: string
  title?: string
  subtitle?: string
  backHref?: string
  backLabel?: string
  initialEditMode?: boolean
  hintDocType?: string | null
  headerExtra?: ReactNode
  showComments?: boolean
}

export function ContractWorkspace({
  documentId: rawDocumentId,
  contractId,
  title,
  subtitle,
  backHref = '/contracts',
  backLabel = 'К реестру',
  initialEditMode = false,
  hintDocType: hintDocTypeProp,
  headerExtra,
  showComments = true,
}: ContractWorkspaceProps) {
  const documentId = normalizeDocumentId(rawDocumentId)
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const autoRunAutofill = searchParams.get('autofill') === '1'
  const extraction = useQuery({
    queryKey: ['document-extraction', documentId],
    queryFn: () => api.getDocumentExtraction(documentId),
    enabled: !!documentId,
    staleTime: 5_000,
  })

  const contract = useQuery({
    queryKey: ['contract', contractId],
    queryFn: () => api.getContract(contractId!),
    enabled: !!contractId && !hintDocTypeProp && !searchParams.get('doc_type'),
  })
  const hintFromContract = contract.data
    ? contractDocTypeFromRegistry({
      contract_subtype: contract.data.contract_subtype,
      admin: contract.data.admin,
      doc_type: contract.data.doc_type,
    })
    : null
  const hintFromSavedFields = extraction.data?.fields_json
    ? extractContractDocType(extraction.data.fields_json as Record<string, unknown>, null)
    : null
  const hintDocType = hintFromSavedFields ?? hintDocTypeProp ?? searchParams.get('doc_type') ?? hintFromContract
  const editFromUrl = searchParams.get('edit') === '1' || searchParams.get('edit') === 'fields'
  const wantEditOnOpen = initialEditMode || editFromUrl || autoRunAutofill

  const [downloading, setDownloading] = useState(false)
  const [previewKey, setPreviewKey] = useState(0)
  const [wordPreviewMode, setWordPreviewMode] = useState<'edit' | 'markup'>(wantEditOnOpen ? 'edit' : 'markup')
  const [wordModified, setWordModified] = useState(false)
  const [fieldsStale, setFieldsStale] = useState(false)
  const [applyingFields, setApplyingFields] = useState(false)
  const [syncingWordFields, setSyncingWordFields] = useState(false)
  const [fieldsPanelKey, setFieldsPanelKey] = useState(0)
  const prevWordModifiedRef = useRef(false)
  const currentFieldsRef = useRef<Record<string, unknown>>({})
  const lastAppliedFieldsKeyRef = useRef('')
  const reopenAttemptedRef = useRef(false)
  const fieldActionsRef = useRef<DocumentFieldsActions | null>(null)
  const onlyOfficeRef = useRef<ContractDraftOnlyOfficeHandle>(null)
  const [fieldActions, setFieldActions] = useState<DocumentFieldsActions | null>(null)

  const handleActionsChange = useCallback((next: DocumentFieldsActions | null) => {
    fieldActionsRef.current = next
    setFieldActions((prev) => {
      if (!next) return null
      if (!prev) return next
      const uiChanged = (
        prev.pending !== next.pending
        || prev.processing !== next.processing
        || prev.saveState !== next.saveState
        || prev.saving !== next.saving
        || prev.approving !== next.approving
        || prev.approveReady !== next.approveReady
        || prev.showApprove !== next.showApprove
        || prev.editingMode !== next.editingMode
      )
      return uiChanged ? next : prev
    })
  }, [])

  const document = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api.getDocument(documentId),
  })

  const onlyofficeStatus = useQuery({
    queryKey: ['onlyoffice-status'],
    queryFn: () => api.getOnlyOfficeStatus(),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  })

  const reopenMutation = useMutation({
    mutationFn: () => api.reopenDocument(documentId),
    onSuccess: () => {
      setWordPreviewMode('edit')
      queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
      if (contractId) queryClient.invalidateQueries({ queryKey: ['contract', contractId] })
    },
    onError: (err) => window.alert(err instanceof Error ? err.message : 'Не удалось переоткрыть документ'),
  })

  useEffect(() => {
    reopenAttemptedRef.current = false
    fieldActionsRef.current = null
    setFieldActions(null)
    setPreviewKey(0)
    setWordModified(false)
    setFieldsStale(false)
    setFieldsPanelKey(0)
    lastAppliedFieldsKeyRef.current = ''
    setWordPreviewMode(wantEditOnOpen ? 'edit' : 'markup')
  }, [documentId, wantEditOnOpen])

  useEffect(() => {
    if (!document.data || !editFromUrl || reopenAttemptedRef.current) return
    reopenAttemptedRef.current = true
    if (REOPENABLE_DOCUMENT_STATUSES.has(document.data.status)) {
      reopenMutation.mutate()
      return
    }
    if (EDITABLE_DOCUMENT_STATUSES.has(document.data.status)) {
      setWordPreviewMode('edit')
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId, document.data, editFromUrl])

  const doc = document.data
  const onlyofficeDraftActive = Boolean(
    onlyofficeStatus.data?.enabled &&
    doc &&
    isDocxFile(doc.mime_type, doc.filename) &&
    EDITABLE_DOCUMENT_STATUSES.has(doc.status),
  )



  const syncWordFields = useCallback(async () => {
    if (!documentId || !onlyofficeDraftActive) return
    setSyncingWordFields(true)
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 1200))
      await queryClient.fetchQuery({
        queryKey: ['document', documentId],
        queryFn: () => api.getDocument(documentId),
      })
      const data = await api.syncFieldsFromWord(documentId)
      if (data.fields_json && Object.keys(data.fields_json).length > 0) {
        const synced = data.fields_json as Record<string, unknown>
        currentFieldsRef.current = synced
        lastAppliedFieldsKeyRef.current = JSON.stringify(synced)
        queryClient.setQueryData(['document-extraction', documentId], (prev: { fields_json?: Record<string, unknown> } | undefined) => (
          prev ? { ...prev, fields_json: synced } : { fields_json: synced }
        ))
        setFieldsPanelKey((key) => key + 1)
      }
      setFieldsStale(false)
      await queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
      await queryClient.invalidateQueries({ queryKey: ['contracts'] })
    } catch (err) {
      console.error('Word→fields sync failed', err)
    } finally {
      setSyncingWordFields(false)
    }
  }, [documentId, onlyofficeDraftActive, queryClient])

  useEffect(() => {
    const wasModified = prevWordModifiedRef.current
    prevWordModifiedRef.current = wordModified
    if (wasModified && !wordModified && documentId && onlyofficeDraftActive) {
      const timer = window.setTimeout(() => { void syncWordFields() }, 300)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [wordModified, documentId, onlyofficeDraftActive, syncWordFields])

  const handleFieldsChange = useCallback((fields: Record<string, unknown>) => {
    currentFieldsRef.current = fields
    const key = JSON.stringify(fields)
    if (wordModified && key !== lastAppliedFieldsKeyRef.current) {
      setFieldsStale(true)
    }
  }, [wordModified])

  const handleDraftAutosaved = useCallback(async () => {
    setPreviewKey((key) => key + 1)
    lastAppliedFieldsKeyRef.current = JSON.stringify(currentFieldsRef.current)
    setFieldsStale(false)
  }, [])

  const handleApplyFieldsToWord = useCallback(async () => {
    if (!documentId) return
    setApplyingFields(true)
    try {
      const fields = currentFieldsRef.current
      await api.refreshDocumentDocx(documentId, fields)
      await queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      await queryClient.refetchQueries({ queryKey: ['document', documentId] })
      lastAppliedFieldsKeyRef.current = JSON.stringify(fields)
      setWordModified(false)
      setFieldsStale(false)
      setPreviewKey((key) => key + 1)
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Не удалось применить поля к Word')
    } finally {
      setApplyingFields(false)
    }
  }, [documentId, queryClient])

  const handleBeforeSaveDraft = useCallback(async () => {
    if (!onlyofficeDraftActive) return
    await onlyOfficeRef.current?.closeAndWaitForSave()
    await queryClient.invalidateQueries({ queryKey: ['document', documentId] })
    await queryClient.fetchQuery({
      queryKey: ['document', documentId],
      queryFn: () => api.getDocument(documentId),
    })
    await new Promise((resolve) => window.setTimeout(resolve, 400))
  }, [onlyofficeDraftActive, documentId, queryClient])

  const switchToMarkupView = useCallback(async () => {
    if (onlyofficeDraftActive && wordModified) {
      await onlyOfficeRef.current?.closeAndWaitForSave()
      await queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      await queryClient.fetchQuery({
        queryKey: ['document', documentId],
        queryFn: () => api.getDocument(documentId),
      })
      await new Promise((resolve) => window.setTimeout(resolve, 400))
    }
    await queryClient.invalidateQueries({ queryKey: ['document-onlyoffice-config', documentId] })
    setWordModified(false)
    setWordPreviewMode('markup')
    setPreviewKey((key) => key + 1)
  }, [onlyofficeDraftActive, wordModified, documentId, queryClient])

  if (document.isLoading && !document.data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
        Загрузка…
      </div>
    )
  }

  if (!document.data || document.isError) {
    return (
      <div className="space-y-4 p-4">
        <Link to={backHref} className="text-sm text-blue-600 hover:underline">{backLabel}</Link>
        <p className="text-slate-500">Документ не найден</p>
      </div>
    )
  }

  const isDraftEditing = wordPreviewMode === 'edit'
  const wordEditorKey = `${doc!.id}:${previewKey}`
  const headerTitle = title ?? doc!.filename

  return (
    <>
      <DocumentPageLayout
        key={documentId}
        backHref={backHref}
        backLabel={backLabel}
        header={(
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
              <h2 className="truncate text-sm font-semibold text-slate-900" title={headerTitle}>{headerTitle}</h2>
              {subtitle && (
                <span className="hidden truncate text-[11px] text-slate-500 lg:inline" title={subtitle}>{subtitle}</span>
              )}
              {doc!.category && <Badge className="hidden shrink-0 px-1.5 py-0 text-[10px] sm:inline-flex">{doc!.category}</Badge>}
              <Badge status={doc!.status} className="shrink-0 px-1.5 py-0 text-[10px]">{doc!.status.replace(/_/g, ' ')}</Badge>
              <span className="hidden shrink-0 text-[11px] text-slate-500 xl:inline">{formatDate(doc!.created_at)}</span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={downloading}
                onClick={async () => {
                  setDownloading(true)
                  try {
                    await downloadDocumentFile(doc!.id, doc!.filename)
                  } catch (err) {
                    window.alert(err instanceof Error ? err.message : 'Не удалось скачать')
                  } finally {
                    setDownloading(false)
                  }
                }}
              >
                <Download className="h-4 w-4" />
                Скачать
              </Button>
              {headerExtra}
            </div>
          </div>
        )}
        toolbar={fieldActions ? (
          <>
            <DocumentReviewActionButtons
              actions={fieldActions}
              actionsRef={fieldActionsRef}
              compactLabels
              saving={fieldActions.saving}
              approving={fieldActions.approving}
              riskChecking={fieldActions.riskChecking}
            />
            {fieldActions.saveState === 'saving' && (
              <span className="flex items-center gap-1 text-xs text-slate-500">
                <Loader2 className="h-3 w-3 animate-spin" /> Сохранение…
              </span>
            )}
            {fieldActions.saveState === 'saved' && (
              <span className="text-xs text-emerald-600">Сохранено</span>
            )}
            {onlyofficeDraftActive && !wordModified && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                disabled={syncingWordFields}
                onClick={() => { void syncWordFields() }}
              >
                Загрузить из Word
              </Button>
            )}
            {syncingWordFields && (
              <span className="flex items-center gap-1 text-xs text-slate-500">
                <Loader2 className="h-3 w-3 animate-spin" /> Синхронизация полей…
              </span>
            )}
            {wordModified && <WordSaveStatus modified={wordModified} />}
            {onlyofficeDraftActive && isDraftEditing && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => { void switchToMarkupView() }}
              >
                Просмотр правок
              </Button>
            )}
            <WordFieldsSyncBanner
              visible={fieldsStale}
              onApply={() => void handleApplyFieldsToWord()}
              applying={applyingFields}
            />
          </>
        ) : undefined}
        left={(
          <ContractDocumentPreview
            ref={onlyOfficeRef}
            documentId={doc!.id}
            filename={doc!.filename}
            mimeType={doc!.mime_type}
            status={doc!.status}
            category={doc!.category}
            wordPreviewMode={wordPreviewMode}
            wordEditorKey={wordEditorKey}
            onlyofficeEnabled={Boolean(onlyofficeStatus.data?.enabled)}
            onDocumentModified={(modified) => {
              setWordModified(modified)
            }}
          />
        )}
        right={(
          <DocumentFieldsPanel
            key={`${doc!.id}:${fieldsPanelKey}`}
            documentId={doc!.id}
            category={doc!.category}
            documentStatus={doc!.status}
            compact
            bare
            hideHeader
            fill
            autoRunAutofill={autoRunAutofill}
            hintDocType={hintDocType}
            editingMode={isDraftEditing}
            actionsPlacement="header"
            onActionsChange={handleActionsChange}
            pauseWordRegen={wordModified}
            onFieldsChange={handleFieldsChange}
            onDraftAutosaved={handleDraftAutosaved}
            onBeforeSaveDraft={handleBeforeSaveDraft}
            onEditDraft={() => setWordPreviewMode('edit')}
            onDraftSaved={async () => {
              setFieldsStale(false)
              lastAppliedFieldsKeyRef.current = JSON.stringify(currentFieldsRef.current)
              await switchToMarkupView()
            }}
          />
        )}
        rightBottom={showComments ? (
          <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden p-3">
            <DocumentCommentsSection key={`comments:${doc!.id}`} documentId={doc!.id} compact fill />
          </div>
        ) : undefined}
        defaultRightWidth={520}
      />

    </>
  )
}
