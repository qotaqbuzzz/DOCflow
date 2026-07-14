import { useCallback, useEffect, useMemo, useRef } from 'react'
import { FieldsOnlyOfficePreview, type FieldsOnlyOfficePreviewHandle } from '@/components/documents/FieldsOnlyOfficePreview'
import { TemplatePreview } from '@/components/documents/TemplatePreview'
import { useDocumentPreview } from '@/context/DocumentPreviewContext'
import type { TemplatePreviewState } from '@/context/DocumentPreviewContext'

interface ContractCreateOnlyOfficePreviewProps {
  state: TemplatePreviewState
  className?: string
}

export function ContractCreateOnlyOfficePreview({ state, className }: ContractCreateOnlyOfficePreviewProps) {
  const {
    setContractDraft,
    registerOnlyOfficeHandle,
    fieldsApplyNonce,
  } = useDocumentPreview()
  const previewRef = useRef<FieldsOnlyOfficePreviewHandle>(null)

  const source = useMemo(() => {
    if (!state.templateId || !state.docType || !state.tenantId) return null
    return {
      kind: 'template' as const,
      tenantId: state.tenantId,
      docType: state.docType,
      templateId: state.templateId,
      fields: state.fields ?? {},
    }
  }, [state.templateId, state.docType, state.tenantId, state.fields])

  const handleDraftChange = useCallback(
    (draft: { draftId: string; contentKey: string } | null) => {
      setContractDraft({
        draftId: draft?.draftId ?? null,
        contentKey: draft?.contentKey ?? null,
      })
    },
    [setContractDraft],
  )

  const handleDocumentModified = useCallback(
    (modified: boolean) => {
      setContractDraft({ wordModified: modified })
    },
    [setContractDraft],
  )

  const handleFieldsStaleChange = useCallback(
    (stale: boolean) => {
      setContractDraft({ fieldsStale: stale })
    },
    [setContractDraft],
  )

  useEffect(() => {
    registerOnlyOfficeHandle({
      closeAndWaitForSave: (timeoutMs) => previewRef.current?.closeAndWaitForSave(timeoutMs) ?? Promise.resolve(),
      getDraftId: () => previewRef.current?.getDraftId() ?? null,
    })
    return () => registerOnlyOfficeHandle(null)
  }, [registerOnlyOfficeHandle])

  return (
    <FieldsOnlyOfficePreview
      ref={previewRef}
      source={source}
      className={className}
      refreshNonce={fieldsApplyNonce}
      onDraftChange={handleDraftChange}
      onDocumentModified={handleDocumentModified}
      onFieldsStaleChange={handleFieldsStaleChange}
      fallback={<TemplatePreview state={state} fill className={className} />}
    />
  )
}
