import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { getExecutorName, getExecutorUserId } from '@/lib/executor'
import { OnlyOfficeEditor, type OnlyOfficeEditorHandle } from '@/components/legal/OnlyOfficeEditor'
import { WordSaveStatus } from '@/components/legal/WordSaveStatus'
import { Button } from '@/components/ui/Button'

export type FieldsOnlyOfficePreviewSource =
  | {
      kind: 'template'
      tenantId: string
      docType: string
      templateId: string
      fields: Record<string, unknown>
    }
  | {
      kind: 'document'
      documentId: string
      fields: Record<string, unknown>
    }

export interface FieldsOnlyOfficePreviewHandle {
  closeAndWaitForSave: (timeoutMs?: number) => Promise<void>
  getDraftId: () => string | null
}

interface FieldsOnlyOfficePreviewProps {
  source: FieldsOnlyOfficePreviewSource | null
  fallback?: ReactNode
  className?: string
  refreshNonce?: number
  /** When true, pause auto-refresh from field changes until user applies fields. */
  pauseOnUserEdit?: boolean
  onDraftChange?: (draft: { draftId: string; contentKey: string } | null) => void
  onDocumentModified?: (modified: boolean) => void
  onFieldsStaleChange?: (stale: boolean) => void
}

const DEBOUNCE_MS = 500

export const FieldsOnlyOfficePreview = forwardRef<FieldsOnlyOfficePreviewHandle, FieldsOnlyOfficePreviewProps>(
  function FieldsOnlyOfficePreview(
    {
      source,
      fallback,
      className,
      refreshNonce = 0,
      pauseOnUserEdit = true,
      onDraftChange,
      onDocumentModified,
      onFieldsStaleChange,
    },
    ref,
  ) {
    const fieldsKey = useMemo(() => JSON.stringify(source?.fields ?? {}), [source?.fields])
    const [debouncedFieldsKey, setDebouncedFieldsKey] = useState(fieldsKey)
    const [userEditedDocument, setUserEditedDocument] = useState(false)
    const [wordModified, setWordModified] = useState(false)
    const [pendingFieldsKey, setPendingFieldsKey] = useState<string | null>(null)
    const editorRef = useRef<OnlyOfficeEditorHandle>(null)
    const draftIdRef = useRef<string | null>(null)

    useEffect(() => {
      const timer = window.setTimeout(() => setDebouncedFieldsKey(fieldsKey), DEBOUNCE_MS)
      return () => window.clearTimeout(timer)
    }, [fieldsKey])

    useEffect(() => {
      if (!pauseOnUserEdit || !userEditedDocument) return
      if (fieldsKey === debouncedFieldsKey) return
      setPendingFieldsKey(fieldsKey)
      onFieldsStaleChange?.(true)
    }, [fieldsKey, debouncedFieldsKey, pauseOnUserEdit, userEditedDocument, onFieldsStaleChange])

    const effectiveFieldsKey = useMemo(() => {
      if (pauseOnUserEdit && userEditedDocument && pendingFieldsKey) {
        return debouncedFieldsKey
      }
      return debouncedFieldsKey
    }, [pauseOnUserEdit, userEditedDocument, pendingFieldsKey, debouncedFieldsKey])

    const onlyofficeStatus = useQuery({
      queryKey: ['onlyoffice-status'],
      queryFn: () => api.getOnlyOfficeStatus(),
    })

    const canUseOnlyOffice = Boolean(onlyofficeStatus.data?.enabled && source)

    const draft = useQuery({
      queryKey: [
        'onlyoffice-fields-draft',
        source?.kind,
        source?.kind === 'template' ? source.templateId : source?.documentId,
        source?.kind === 'template' ? source.docType : null,
        source?.kind === 'template' ? source.tenantId : null,
        effectiveFieldsKey,
        refreshNonce,
      ],
      queryFn: () => {
        if (!source) throw new Error('No preview source')
        if (source.kind === 'template') {
          return api.createOnlyOfficeDraft({
            tenant_id: source.tenantId,
            doc_type: source.docType,
            template_id: source.templateId,
            fields_json: source.fields,
          })
        }
        return api.createOnlyOfficeDraftForDocument(source.documentId, source.fields)
      },
      enabled: canUseOnlyOffice,
      staleTime: 0,
      retry: 1,
      placeholderData: keepPreviousData,
    })

    useEffect(() => {
      const nextId = draft.data?.draftId ?? null
      draftIdRef.current = nextId
      if (draft.data?.draftId && draft.data.contentKey) {
        onDraftChange?.({ draftId: draft.data.draftId, contentKey: draft.data.contentKey })
      } else if (!draft.isFetching) {
        onDraftChange?.(null)
      }
    }, [draft.data?.draftId, draft.data?.contentKey, draft.isFetching, onDraftChange])

    const editorConfig = useQuery({
      queryKey: ['onlyoffice-fields-draft-config', draft.data?.draftId, draft.data?.contentKey],
      queryFn: () =>
        api.getOnlyOfficeDraftConfig(draft.data!.draftId, {
          userName: getExecutorName(),
          userId: getExecutorUserId(),
        }),
      enabled: !!draft.data?.draftId,
      staleTime: 0,
      placeholderData: keepPreviousData,
    })

    useImperativeHandle(ref, () => ({
      closeAndWaitForSave: async (timeoutMs) => editorRef.current?.closeAndWaitForSave(timeoutMs),
      getDraftId: () => draftIdRef.current,
    }))

    const handleApplyFields = () => {
      setUserEditedDocument(false)
      setPendingFieldsKey(null)
      onFieldsStaleChange?.(false)
      setDebouncedFieldsKey(fieldsKey)
    }

    const handleDocumentModified = (modified: boolean) => {
      setWordModified(modified)
      if (modified) setUserEditedDocument(true)
      onDocumentModified?.(modified)
    }

    if (!canUseOnlyOffice) {
      return <>{fallback}</>
    }

    if ((draft.isLoading && !draft.data) || (editorConfig.isLoading && !editorConfig.data)) {
      return (
        <div className="flex h-full min-h-[360px] items-center justify-center text-sm text-slate-500">
          Подготовка документа в Word…
        </div>
      )
    }

    if (draft.error || editorConfig.error) {
      const message =
        (draft.error instanceof Error ? draft.error.message : null) ??
        (editorConfig.error instanceof Error ? editorConfig.error.message : null) ??
        'OnlyOffice недоступен'
      return (
        <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-red-700">{message}</p>
          {fallback}
        </div>
      )
    }

    if (!editorConfig.data) {
      return <>{fallback}</>
    }

    const updating = draft.isFetching || editorConfig.isFetching

    return (
      <div className="relative flex h-full min-h-[360px] w-full flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-xs text-slate-600">
            Редактируйте текст договора напрямую — правки сохранятся при создании.
          </p>
          <div className="flex items-center gap-2">
            {pendingFieldsKey && (
              <Button size="sm" variant="outline" onClick={handleApplyFields}>
                Применить поля
              </Button>
            )}
            <WordSaveStatus modified={wordModified} />
          </div>
        </div>
        <div className="relative min-h-0 flex-1">
          {updating && (
            <div className="pointer-events-none absolute right-3 top-3 z-10 rounded-full bg-white/90 px-2 py-1 text-[11px] text-slate-500 shadow-sm">
              Обновление…
            </div>
          )}
          <OnlyOfficeEditor
            ref={editorRef}
            key={`${draft.data?.draftId}:${draft.data?.contentKey}:${refreshNonce}`}
            editorConfig={editorConfig.data}
            className={className ?? 'h-full min-h-[480px]'}
            onDocumentModified={handleDocumentModified}
          />
        </div>
      </div>
    )
  },
)
