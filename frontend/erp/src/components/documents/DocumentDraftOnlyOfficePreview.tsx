import { useMemo, type ReactNode } from 'react'
import { FieldsOnlyOfficePreview } from '@/components/documents/FieldsOnlyOfficePreview'
import { isDocxFile } from '@/components/documents/DocumentSourcePreview'

interface DocumentDraftOnlyOfficePreviewProps {
  documentId: string
  filename: string
  mimeType?: string
  fields: Record<string, unknown>
  refreshNonce?: number
  fallback?: ReactNode
  className?: string
}

export function DocumentDraftOnlyOfficePreview({
  documentId,
  filename,
  mimeType,
  fields,
  refreshNonce,
  fallback,
  className,
}: DocumentDraftOnlyOfficePreviewProps) {
  const source = useMemo(() => {
    if (!isDocxFile(mimeType, filename)) return null
    return {
      kind: 'document' as const,
      documentId,
      fields,
    }
  }, [documentId, filename, mimeType, fields])

  return (
    <FieldsOnlyOfficePreview
      source={source}
      refreshNonce={refreshNonce}
      className={className}
      fallback={fallback}
    />
  )
}
