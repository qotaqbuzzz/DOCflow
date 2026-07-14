import { forwardRef, useImperativeHandle, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { DocumentOnlyOfficeEditor } from '@/components/documents/DocumentOnlyOfficeEditor'
import type { OnlyOfficeEditorHandle } from '@/components/legal/OnlyOfficeEditor'

export interface ContractDraftOnlyOfficeHandle {
  closeAndWaitForSave: (timeoutMs?: number) => Promise<void>
}

interface ContractDraftOnlyOfficePaneProps {
  documentId: string
  wordEditorKey: string
  wordPreviewMode: 'edit' | 'markup'
  className?: string
  fallback?: ReactNode
  onDocumentModified?: (modified: boolean) => void
}

export const ContractDraftOnlyOfficePane = forwardRef<
  ContractDraftOnlyOfficeHandle,
  ContractDraftOnlyOfficePaneProps
>(function ContractDraftOnlyOfficePane(
  {
    documentId,
    wordEditorKey,
    wordPreviewMode,
    className,
    fallback,
    onDocumentModified,
  },
  ref,
) {
  const editEditorRef = useRef<OnlyOfficeEditorHandle>(null)
  const isView = wordPreviewMode === 'markup'
  const mode = isView ? 'view' : 'edit'

  useImperativeHandle(ref, () => ({
    closeAndWaitForSave: async (timeoutMs) => {
      if (isView) return
      await editEditorRef.current?.closeAndWaitForSave(timeoutMs)
    },
  }))

  return (
    <div className={cn('flex h-full min-h-[360px] flex-col', className)}>
      <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <p className="text-xs text-slate-600">
          {isView
            ? 'Просмотр — правки отмечены в тексте, автор виден в сносках'
            : 'Редактирование — все правки фиксируются как исправления с вашим именем'}
        </p>
      </div>
      <div className="relative min-h-0 flex-1">
        <DocumentOnlyOfficeEditor
          ref={isView ? undefined : editEditorRef}
          key={`${mode}:${wordEditorKey}`}
          documentId={documentId}
          editorKey={wordEditorKey}
          mode={mode}
          active
          className="h-full min-h-[320px]"
          onDocumentModified={isView ? undefined : onDocumentModified}
          fallback={fallback}
        />
      </div>
    </div>
  )
})
