import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { renderAsync } from 'docx-preview'
import { FileText } from 'lucide-react'
import { PreviewZoomArea } from '@/components/documents/PreviewZoomArea'
import { cn } from '@/lib/utils'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export interface DocxFaithfulPreviewProps {
  cacheKey: string
  filename?: string
  pdfUrl?: string
  docxUrl?: string
  loadDocx?: () => Promise<Blob | ArrayBuffer>
  loadPdf?: () => Promise<Blob>
  className?: string
  compact?: boolean
}

export function DocxFaithfulPreview({
  cacheKey,
  filename,
  pdfUrl,
  docxUrl,
  loadDocx,
  loadPdf,
  className,
  compact,
}: DocxFaithfulPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<'loading' | 'pdf' | 'docx' | 'error'>('loading')
  const [pdfSrc, setPdfSrc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const instanceId = useId()

  const renderDocxBlob = useCallback(async (blob: Blob) => {
    const container = containerRef.current
    if (!container) return
    container.innerHTML = ''
    await renderAsync(blob, container, container, {
      className: 'docx-preview-faithful',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
    })
    setMode('docx')
  }, [])

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null

    const run = async () => {
      setMode('loading')
      setError(null)
      setPdfSrc(null)
      if (containerRef.current) containerRef.current.innerHTML = ''

      const tryPdfBlob = async (blob: Blob) => {
        if (cancelled) return true
        if ((blob.type || '').includes('pdf') || blob.size > 4) {
          objectUrl = URL.createObjectURL(blob)
          setPdfSrc(objectUrl)
          setMode('pdf')
          return true
        }
        return false
      }

      if (loadPdf) {
        try {
          const pdfBlob = await loadPdf()
          if (!cancelled && (pdfBlob.type || '').includes('pdf')) {
            await tryPdfBlob(pdfBlob)
            return
          }
        } catch {
          // fall through
        }
      }

      if (pdfUrl) {
        try {
          const res = await fetch(pdfUrl)
          if (!cancelled && res.ok && (res.headers.get('content-type') ?? '').includes('pdf')) {
            await tryPdfBlob(await res.blob())
            return
          }
        } catch {
          // fall through to docx rendering
        }
      }

      try {
        let blob: Blob
        if (loadDocx) {
          const data = await loadDocx()
          blob = data instanceof Blob ? data : new Blob([data], { type: DOCX_MIME })
        } else if (docxUrl) {
          const res = await fetch(docxUrl)
          if (!res.ok) throw new Error(`Не удалось загрузить документ (${res.status})`)
          blob = await res.blob()
        } else {
          throw new Error('Источник превью не задан')
        }
        if (cancelled) return
        await renderDocxBlob(blob)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Ошибка превью Word')
          setMode('error')
        }
      }
    }

    void run()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [cacheKey, pdfUrl, docxUrl, loadDocx, loadPdf, renderDocxBlob])

  return (
    <div className={cn('flex h-full min-h-0 flex-col overflow-hidden', className)}>
      {!compact && (
        <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <p className="truncate text-sm font-medium text-slate-900">{filename ?? 'Документ Word'}</p>
          <p className="text-xs text-slate-500">
            {mode === 'pdf' ? 'Превью PDF (LibreOffice)' : 'Превью Word'}
          </p>
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {mode === 'error' && (
          <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center">
            <FileText className="h-10 w-10 text-slate-300" />
            <p className="text-sm text-slate-600">{error}</p>
          </div>
        )}
        {mode === 'pdf' && pdfSrc && (
          <PreviewZoomArea cacheKey={`${cacheKey}-pdf`} contentClassName="py-4">
            <iframe
              title={filename ?? 'Word PDF preview'}
              src={pdfSrc}
              className="pointer-events-none mx-auto block min-h-[80vh] w-full max-w-[920px] border-0 bg-white shadow-sm"
            />
          </PreviewZoomArea>
        )}
        {(mode === 'docx' || mode === 'loading') && (
          <PreviewZoomArea cacheKey={`${cacheKey}-docx-${instanceId}`} contentClassName="py-4">
            {mode === 'loading' && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/80 text-sm text-slate-500">
                Загрузка превью…
              </div>
            )}
            <div
              ref={containerRef}
              className="docx-preview-host mx-auto max-w-[920px] bg-white shadow-sm [&_.docx-preview-faithful]:!bg-white"
            />
          </PreviewZoomArea>
        )}
      </div>
    </div>
  )
}
