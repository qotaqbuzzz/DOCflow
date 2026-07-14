import { forwardRef, useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { getExecutorName, getExecutorUserId } from '@/lib/executor'
import { cn } from '@/lib/utils'
import { OnlyOfficeEditor, type OnlyOfficeEditorHandle } from '@/components/legal/OnlyOfficeEditor'

interface DocumentOnlyOfficeEditorProps {
  documentId: string
  editorKey: string
  mode?: 'edit' | 'view'
  active?: boolean
  className?: string
  fallback?: ReactNode
  onDocumentModified?: (modified: boolean) => void
}

export const DocumentOnlyOfficeEditor = forwardRef<OnlyOfficeEditorHandle, DocumentOnlyOfficeEditorProps>(
  function DocumentOnlyOfficeEditor(
    {
      documentId,
      editorKey,
      mode = 'edit',
      active = true,
      className,
      fallback,
      onDocumentModified,
    },
    ref,
  ) {
    const [editorFailed, setEditorFailed] = useState(false)
    const [keepAlive, setKeepAlive] = useState(active)

    useEffect(() => {
      if (active) setKeepAlive(true)
    }, [active])

    useEffect(() => {
      setEditorFailed(false)
    }, [documentId, editorKey, mode])

    const config = useQuery({
      queryKey: ['document-onlyoffice-config', documentId, editorKey, mode],
      queryFn: () =>
        api.getDocumentOnlyOfficeConfig(documentId, {
          userName: getExecutorName(),
          userId: getExecutorUserId(),
          mode,
        }),
      enabled: !!documentId && !editorFailed && keepAlive,
      staleTime: mode === 'view' ? 0 : 120_000,
      retry: 1,
    })

    if (!keepAlive) {
      return null
    }

    if (editorFailed) {
      if (fallback) return <>{fallback}</>
      return (
        <div className="flex h-full min-h-[360px] items-center justify-center p-6 text-center text-sm text-red-700">
          OnlyOffice недоступен
        </div>
      )
    }

    if (config.isLoading && !config.data) {
      if (!active) return null
      return (
        <div className="flex h-full min-h-[360px] items-center justify-center text-sm text-slate-500">
          {mode === 'view' ? 'Открытие Word для просмотра…' : 'Подключение к редактору Word…'}
        </div>
      )
    }

    if (config.error || !config.data) {
      if (fallback) return <>{fallback}</>
      const message = config.error instanceof Error ? config.error.message : 'OnlyOffice недоступен'
      return (
        <div className="flex h-full min-h-[360px] items-center justify-center p-6 text-center text-sm text-red-700">
          {message}
        </div>
      )
    }

    return (
      <div className={cn('h-full', !active && 'invisible')}>
        <OnlyOfficeEditor
          ref={ref}
          editorConfig={config.data}
          className={className}
          onDocumentModified={mode === 'edit' && active ? onDocumentModified : undefined}
          onError={() => setEditorFailed(true)}
        />
      </div>
    )
  },
)
