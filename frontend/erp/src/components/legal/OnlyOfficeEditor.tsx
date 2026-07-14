import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import type { OnlyOfficeEditorConfig } from './onlyoffice.d'

export interface OnlyOfficeEditorHandle {
  /** Destroy editor and wait for OnlyOffice to finish autosave (best effort). */
  closeAndWaitForSave: (timeoutMs?: number) => Promise<void>
}

interface OnlyOfficeEditorProps {
  editorConfig: OnlyOfficeEditorConfig
  className?: string
  onReady?: () => void
  onError?: (message: string) => void
  /** Fired when OnlyOffice reports dirty (true) or saved to server (false). */
  onDocumentModified?: (modified: boolean) => void
}

function loadOnlyOfficeScript(documentServerUrl: string): Promise<void> {
  const src = `${documentServerUrl.replace(/\/$/, '')}/web-apps/apps/api/documents/api.js`
  if (window.DocsAPI) {
    const existing = document.querySelector(`script[src="${src}"]`)
    if (existing) return Promise.resolve()
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`Не удалось загрузить OnlyOffice (${src})`))
    document.body.appendChild(script)
  })
}

function waitForSaved(
  getModified: () => boolean | null | undefined,
  timeoutMs: number,
): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now()
    const tick = () => {
      if (getModified() === false || Date.now() - started >= timeoutMs) {
        resolve()
        return
      }
      window.setTimeout(tick, 200)
    }
    tick()
  })
}

function configIdentity(editorConfig: OnlyOfficeEditorConfig): string {
  const cfg = editorConfig.config as {
    document?: { key?: string }
    editorConfig?: { mode?: string }
  }
  const docKey = cfg.document?.key ?? ''
  const mode = cfg.editorConfig?.mode ?? ''
  return `${editorConfig.documentServerUrl}|${docKey}|${mode}`
}

export const OnlyOfficeEditor = forwardRef<OnlyOfficeEditorHandle, OnlyOfficeEditorProps>(
  function OnlyOfficeEditor(
    { editorConfig, className, onReady, onError, onDocumentModified },
    ref,
  ) {
    const wrapperRef = useRef<HTMLDivElement>(null)
    const hostRef = useRef<HTMLDivElement | null>(null)
    const [hostId] = useState(() => `onlyoffice-${Math.random().toString(36).slice(2)}`)
    const editorRef = useRef<{ destroyEditor?: () => void } | null>(null)
    const onModifiedRef = useRef(onDocumentModified)
    const onReadyRef = useRef(onReady)
    const onErrorRef = useRef(onError)
    const modifiedRef = useRef<boolean | null>(null)
    onModifiedRef.current = onDocumentModified
    onReadyRef.current = onReady
    onErrorRef.current = onError
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const configKey = configIdentity(editorConfig)

    useImperativeHandle(ref, () => ({
      closeAndWaitForSave: async (timeoutMs = 12_000) => {
        const editor = editorRef.current
        if (!editor) return
        if (modifiedRef.current) {
          editor.destroyEditor?.()
          await waitForSaved(() => modifiedRef.current, timeoutMs)
          await new Promise((resolve) => window.setTimeout(resolve, 400))
          return
        }
        editor.destroyEditor?.()
        await new Promise((resolve) => window.setTimeout(resolve, 200))
      },
    }))

    useEffect(() => {
      let cancelled = false
      const wrapper = wrapperRef.current
      if (!wrapper) return undefined

      let host = hostRef.current
      if (!host || !wrapper.contains(host)) {
        host = document.createElement('div')
        host.id = hostId
        host.className = 'h-full w-full'
        wrapper.appendChild(host)
        hostRef.current = host
      }


      const init = async () => {
        setLoading(true)
        setError(null)
        try {
          await loadOnlyOfficeScript(editorConfig.documentServerUrl)
          if (cancelled || !window.DocsAPI || !hostRef.current) {
            throw new Error('OnlyOffice API недоступен')
          }
          editorRef.current?.destroyEditor?.()
          editorRef.current = new window.DocsAPI.DocEditor(hostRef.current.id, {
            ...editorConfig.config,
            height: '100%',
            width: '100%',
            events: {
              onAppReady: () => {
                if (!cancelled) {
                  setLoading(false)
                  modifiedRef.current = false
                  onReadyRef.current?.()
                  onModifiedRef.current?.(false)
                }
              },
              onError: (event: { data?: { errorDescription?: string } }) => {
                const msg = event?.data?.errorDescription ?? 'Ошибка редактора OnlyOffice'
                if (!cancelled) {
                  setError(msg)
                  setLoading(false)
                  onErrorRef.current?.(msg)
                }
              },
              onDocumentStateChange: (event: { data?: boolean }) => {
                if (!cancelled) {
                  const modified = Boolean(event?.data)
                  modifiedRef.current = modified
                  onModifiedRef.current?.(modified)
                }
              },
            },
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'OnlyOffice не загрузился'
          if (!cancelled) {
            setError(msg)
            setLoading(false)
            onErrorRef.current?.(msg)
          }
        }
      }

      void init()

      return () => {
        cancelled = true
        const hostEl = hostRef.current
        try {
          editorRef.current?.destroyEditor?.()
        } catch {
          /* OnlyOffice may already have detached DOM nodes */
        }
        editorRef.current = null
        if (hostEl && wrapper.contains(hostEl)) {
          hostEl.replaceChildren()
          wrapper.removeChild(hostEl)
        }
        hostRef.current = null
      }
    }, [configKey, hostId])

    if (error) {
      return (
        <div className={cn('flex h-full items-center justify-center p-6 text-center text-sm text-red-700', className)}>
          {error}
        </div>
      )
    }

    return (
      <div ref={wrapperRef} className={cn('relative h-full min-h-[480px] w-full', className)}>
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/80 text-sm text-slate-500">
            Загрузка редактора Word…
          </div>
        )}
      </div>
    )
  },
)
