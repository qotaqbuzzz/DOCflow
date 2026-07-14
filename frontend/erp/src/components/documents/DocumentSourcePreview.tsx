import { resolveDocumentFileUrl, resolveDocumentWordPdfUrl } from '@/lib/api'
import { DocxFaithfulPreview } from '@/components/documents/DocxFaithfulPreview'
import { PreviewZoomArea } from '@/components/documents/PreviewZoomArea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { FileText } from 'lucide-react'

export function isDocxFile(mimeType?: string, filename?: string) {
  const mime = mimeType ?? ''
  const name = (filename ?? '').toLowerCase()
  return (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/msword' ||
    name.endsWith('.docx') ||
    name.endsWith('.doc')
  )
}

function canInlinePreview(mimeType?: string, filename?: string) {
  const mime = mimeType ?? ''
  const name = filename?.toLowerCase() ?? ''
  return (
    mime === 'application/pdf' ||
    name.endsWith('.pdf') ||
    mime.startsWith('image/') ||
    mime.startsWith('text/') ||
    name.endsWith('.txt') ||
    isDocxFile(mimeType, filename)
  )
}

function IframePreview({ documentId, filename, src }: { documentId: string; filename: string; src: string }) {
  return (
    <PreviewZoomArea cacheKey={documentId}>
      <iframe
        key={documentId}
        title={filename}
        src={src}
        className="pointer-events-none h-full w-full border-0 bg-white"
      />
    </PreviewZoomArea>
  )
}

function DocxFaithfulDocumentPreview({ documentId, filename }: { documentId: string; filename: string }) {
  const isLegacyDoc = filename.toLowerCase().endsWith('.doc') && !filename.toLowerCase().endsWith('.docx')

  if (isLegacyDoc) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center">
        <FileText className="h-10 w-10 text-slate-300" />
        <p className="text-sm text-slate-600">Legacy .doc preview is not supported. Save as .docx to preview here.</p>
      </div>
    )
  }

  return (
    <DocxFaithfulPreview
      cacheKey={documentId}
      filename={filename}
      pdfUrl={resolveDocumentWordPdfUrl(documentId)}
      docxUrl={resolveDocumentFileUrl(documentId)}
      compact
      className="h-full"
    />
  )
}

interface DocumentSourcePreviewProps {
  documentId: string
  filename: string
  mimeType?: string
  status?: string
  category?: string | null
  className?: string
  compact?: boolean
}

export function DocumentSourcePreview({
  documentId,
  filename,
  mimeType,
  status,
  category,
  className,
  compact,
}: DocumentSourcePreviewProps) {
  const src = resolveDocumentFileUrl(documentId)
  const inline = canInlinePreview(mimeType, filename)
  const docx = isDocxFile(mimeType, filename)

  return (
    <Card className={cn('flex h-full flex-col overflow-hidden', className)}>
      {!compact && (
        <CardHeader className="shrink-0 border-b border-slate-100 bg-slate-50/50 py-3">
          <CardTitle className="truncate text-sm">{filename}</CardTitle>
          <p className="text-xs text-slate-500">Source document</p>
          {(status || category) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {status && <Badge status={status}>{status.replace(/_/g, ' ')}</Badge>}
              {category && <Badge>{category}</Badge>}
              {docx && <Badge>Word</Badge>}
            </div>
          )}
        </CardHeader>
      )}
      <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
        {inline && docx ? (
          <DocxFaithfulDocumentPreview documentId={documentId} filename={filename} />
        ) : inline ? (
          <IframePreview documentId={documentId} filename={filename} src={src} />
        ) : (
          <div
            className={cn(
              'flex h-full flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center',
              compact ? 'min-h-0' : 'min-h-[420px]',
            )}
          >
            <FileText className="h-10 w-10 text-slate-300" />
            <p className="text-sm text-slate-600">Inline preview is not available for this file type.</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
