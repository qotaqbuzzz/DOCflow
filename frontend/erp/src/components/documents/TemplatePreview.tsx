import { useCallback, useMemo } from 'react'
import { api, getLegalTemplateDocxUrl, resolveLegalTemplateWordPdfUrl } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { TemplatePreviewState } from '@/context/DocumentPreviewContext'
import { TemplateTextPreview } from './TemplateTextPreview'
import { DocxFaithfulPreview } from './DocxFaithfulPreview'

interface TemplatePreviewProps {
  state: TemplatePreviewState
  className?: string
  fill?: boolean
}

function TemplateDocxLoader({ state, className, fill }: TemplatePreviewProps) {
  // Live preview: render via docxtpl whenever we know template + doc type (fields may be partial).
  const useFilledPreview = Boolean(state.templateId && state.docType)

  const cacheKey = useMemo(
    () =>
      [
        state.templateId,
        state.tenantId,
        state.docType,
        state.revision ?? '0',
        useFilledPreview ? JSON.stringify(state.fields) : 'raw',
      ].join(':'),
    [state.templateId, state.tenantId, state.docType, state.revision, state.fields, useFilledPreview],
  )

  const loadPdf = useCallback(async () => {
    if (!useFilledPreview || !state.docType) throw new Error('no filled preview')
    return api.previewGeneratedDocxFile(
      state.docType,
      state.fields ?? {},
      state.tenantId,
      state.templateId,
      true,
    )
  }, [useFilledPreview, state.docType, state.fields, state.tenantId, state.templateId])

  const loadDocx = useCallback(async () => {
    if (useFilledPreview && state.docType) {
      return api.previewGeneratedDocxFile(
        state.docType,
        state.fields ?? {},
        state.tenantId,
        state.templateId,
        false,
      )
    }
    if (!state.templateId) throw new Error('templateId required')
    const res = await fetch(getLegalTemplateDocxUrl(state.templateId, state.tenantId, state.revision))
    if (!res.ok) throw new Error(`Не удалось загрузить шаблон (${res.status})`)
    return res.blob()
  }, [useFilledPreview, state.docType, state.fields, state.tenantId, state.templateId])

  const pdfUrl = useMemo(() => {
    if (useFilledPreview && state.docType) {
      return undefined
    }
    if (state.templateId) {
      return resolveLegalTemplateWordPdfUrl(state.templateId, state.tenantId)
    }
    return undefined
  }, [useFilledPreview, state.docType, state.templateId, state.tenantId])

  const docxUrl = useMemo(() => {
    if (useFilledPreview || !state.templateId) return undefined
    return getLegalTemplateDocxUrl(state.templateId, state.tenantId, state.revision)
  }, [useFilledPreview, state.templateId, state.tenantId, state.revision])

  return (
    <div className={cn(fill && 'h-full', className)}>
      <DocxFaithfulPreview
        cacheKey={cacheKey}
        filename={state.filename}
        pdfUrl={pdfUrl}
        docxUrl={docxUrl}
        loadDocx={useFilledPreview ? loadDocx : undefined}
        loadPdf={useFilledPreview ? loadPdf : undefined}
        className="h-full"
      />
    </div>
  )
}

export function TemplatePreview({ state, className, fill }: TemplatePreviewProps) {
  if (state.format === 'docx') {
    return <TemplateDocxLoader state={state} className={className} fill={fill} />
  }

  return <TemplateTextPreview text={state.text ?? ''} className={className} fill={fill} />
}
