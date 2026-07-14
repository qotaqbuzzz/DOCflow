import { forwardRef } from 'react'
import {
  EDITABLE_DOCUMENT_STATUSES,
  FINALIZED_DOCUMENT_STATUSES,
  resolveDocumentFinalPdfUrl,
  resolveDocumentWordPdfUrl,
} from '@/lib/api'
import { DocxFaithfulPreview } from '@/components/documents/DocxFaithfulPreview'
import { DocumentOnlyOfficeEditor } from '@/components/documents/DocumentOnlyOfficeEditor'
import { DocumentSourcePreview, isDocxFile } from '@/components/documents/DocumentSourcePreview'
import {
  ContractDraftOnlyOfficePane,
  type ContractDraftOnlyOfficeHandle,
} from '@/components/contracts/ContractDraftOnlyOfficePane'

export const ContractDocumentPreview = forwardRef<
  ContractDraftOnlyOfficeHandle,
  {
    documentId: string
    filename?: string
    mimeType?: string
    status?: string
    category?: string | null
    wordPreviewMode: 'edit' | 'markup'
    wordEditorKey: string
    onlyofficeEnabled: boolean
    onDocumentModified?: (modified: boolean) => void
  }
>(function ContractDocumentPreview(
  {
    documentId,
    filename,
    mimeType,
    status,
    category,
    wordPreviewMode,
    wordEditorKey,
    onlyofficeEnabled,
    onDocumentModified,
  },
  ref,
) {
  const docStatus = status ?? 'draft'
  const isDraft = EDITABLE_DOCUMENT_STATUSES.has(docStatus)
  const isFinalized = FINALIZED_DOCUMENT_STATUSES.has(docStatus)
  const isDocx = isDocxFile(mimeType, filename)
  const showFinalPdf = isFinalized && docStatus === 'loaded'

  const fallback = (
    <DocumentSourcePreview
      documentId={documentId}
      filename={filename ?? "document"}
      mimeType={mimeType ?? ''}
      status={docStatus}
      category={category}
      className="h-full min-h-[360px] border-0 shadow-none"
    />
  )

  if (showFinalPdf) {
    return (
      <iframe
        title={filename ?? 'Финальный PDF'}
        src={resolveDocumentFinalPdfUrl(documentId)}
        className="h-full min-h-[480px] w-full border-0 bg-white"
      />
    )
  }

  if (onlyofficeEnabled && isDocx && isDraft) {
    return (
      <ContractDraftOnlyOfficePane
        ref={ref}
        documentId={documentId}
        wordEditorKey={wordEditorKey}
        wordPreviewMode={wordPreviewMode}
        fallback={fallback}
        onDocumentModified={onDocumentModified}
      />
    )
  }

  if (onlyofficeEnabled && isDocx && isFinalized) {
    return (
      <DocumentOnlyOfficeEditor
        documentId={documentId}
        editorKey={wordEditorKey}
        mode="view"
        className="h-full min-h-[360px]"
        fallback={fallback}
      />
    )
  }

  if (isDocx) {
    return (
      <DocxFaithfulPreview
        cacheKey={wordEditorKey}
        filename={filename ?? "document"}
        pdfUrl={resolveDocumentWordPdfUrl(documentId)}
        className="min-h-[480px] border-0 shadow-none"
        compact
      />
    )
  }

  return fallback
})
