import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { DocxFaithfulPreview } from '@/components/documents/DocxFaithfulPreview'
import { DocumentSourcePreview, isDocxFile } from '@/components/documents/DocumentSourcePreview'
import { WordSaveStatus } from '@/components/legal/WordSaveStatus'
import { buildCreateContractUrl } from '@/lib/navigation'
import { resolveDocumentFinalPdfUrl, resolveDocumentWordPdfUrl, FINALIZED_DOCUMENT_STATUSES } from '@/lib/api'
import { useContractDocumentActions } from '@/hooks/useContractDocumentActions'
import { ExternalLink, FileText, Loader2, Pencil, RotateCcw } from 'lucide-react'

interface ContractDocumentTabProps {
  documentId?: string | null
  contractStatus?: string | null
}

function FinalPdfPreview({ documentId, filename }: { documentId: string; filename?: string }) {
  const src = resolveDocumentFinalPdfUrl(documentId)
  return (
    <iframe
      title={filename ?? 'Финальный PDF'}
      src={src}
      className="h-full min-h-[480px] w-full border-0 bg-white"
    />
  )
}

export function ContractDocumentTab({ documentId, contractStatus }: ContractDocumentTabProps) {
  const {
    document,
    doc,
    canEdit,
    isFinalizedDoc,
    saveState,
    saving,
    reopening,
    handleSaveDraft,
    handleEdit,
    handleOpenWord,
    handleDownloadPdf,
    handleReopen,
  } = useContractDocumentActions(documentId, contractStatus)

  if (!documentId) {
    return (
      <Card className="p-6 text-center">
        <FileText className="mx-auto h-10 w-10 text-slate-300" />
        <p className="mt-3 text-sm text-slate-600">К договору не привязан исходный файл.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Link to={buildCreateContractUrl({ step: 'method', mode: 'upload' })}>
            <Button variant="primary">Загрузить договор</Button>
          </Link>
          <Link to={buildCreateContractUrl({ step: 'method' })}>
            <Button variant="outline">Создать из шаблона</Button>
          </Link>
        </div>
      </Card>
    )
  }

  if (document.isLoading) {
    return <p className="text-sm text-slate-500">Загрузка документа…</p>
  }

  if (!doc) {
    return <p className="text-sm text-slate-500">Документ не найден</p>
  }

  const showFinalPdf = Boolean(doc.has_final_pdf) || (isFinalizedDoc && contractStatus === 'active')
  const isDocx = isDocxFile(doc.mime_type, doc.filename)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium text-slate-900">
            {showFinalPdf && doc.final_pdf_filename ? doc.final_pdf_filename : doc.filename}
          </p>
          <p className="text-xs text-slate-500">
            {showFinalPdf && doc.has_final_pdf ? 'Финальный PDF' : doc.mime_type ?? '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canEdit && isDocx && (
            <WordSaveStatus modified={saveState === 'saving'} />
          )}
          {canEdit && (
            saveState === 'saved' ? (
              <Button variant="primary" size="sm" className="h-8" onClick={handleEdit}>
                <Pencil className="h-4 w-4" />
                Редактировать черновик
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="h-8"
                onClick={handleSaveDraft}
                loading={saving}
                disabled={saving}
              >
                Сохранить черновик
              </Button>
            )
          )}
          {showFinalPdf && doc.has_final_pdf && (
            <>
              <Button variant="outline" size="sm" onClick={handleDownloadPdf}>
                Скачать PDF
              </Button>
              {isDocx && (
                <Button variant="outline" size="sm" onClick={handleOpenWord}>
                  <ExternalLink className="h-4 w-4" />
                  Открыть Word
                </Button>
              )}
            </>
          )}
          {!canEdit && FINALIZED_DOCUMENT_STATUSES.has(doc.status) && (
            <Button variant="outline" size="sm" onClick={handleReopen} loading={reopening}>
              <RotateCcw className="h-4 w-4" />
              Переоткрыть
            </Button>
          )}
        </div>
      </div>

      {saveState === 'saved' && (
        <p className="text-xs text-emerald-600">Черновик сохранён</p>
      )}
      {saveState === 'error' && (
        <p className="text-xs text-red-600">Не удалось сохранить черновик</p>
      )}

      <Card className="overflow-hidden p-0">
        {showFinalPdf && doc.has_final_pdf ? (
          <FinalPdfPreview documentId={doc.id} filename={doc.final_pdf_filename ?? undefined} />
        ) : isDocx ? (
          <DocxFaithfulPreview
            cacheKey={`${doc.id}:${doc.updated_at ?? doc.status}`}
            filename={doc.filename}
            pdfUrl={resolveDocumentWordPdfUrl(doc.id)}
            className="min-h-[480px] border-0 shadow-none"
            compact
          />
        ) : (
          <DocumentSourcePreview
            documentId={doc.id}
            filename={doc.filename}
            mimeType={doc.mime_type}
            status={doc.status}
            category={doc.category}
            className="min-h-[480px] border-0 shadow-none"
          />
        )}
      </Card>

      {document.isFetching && (
        <p className="flex items-center gap-1 text-xs text-slate-400">
          <Loader2 className="h-3 w-3 animate-spin" />
          Обновление…
        </p>
      )}
    </div>
  )
}
