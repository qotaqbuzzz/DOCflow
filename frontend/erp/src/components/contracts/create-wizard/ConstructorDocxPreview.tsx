import { useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { renderAsync } from 'docx-preview'

interface ConstructorDocxPreviewProps {
  constructorId: string
  tenantId?: string
  templateId?: string
  answers: Record<string, unknown>
  partiesFields: Record<string, unknown>
  className?: string
}

export function ConstructorDocxPreview({
  constructorId,
  tenantId,
  templateId,
  answers,
  partiesFields,
  className,
}: ConstructorDocxPreviewProps) {
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const containerId = 'constructor-docx-preview'

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const blob = await api.previewLegalConstructor(constructorId, {
          tenant_id: tenantId,
          template_id: templateId,
          answers,
          parties_fields: partiesFields,
        })
        if (cancelled) return
        const el = document.getElementById(containerId)
        if (!el) return
        el.innerHTML = ''
        await renderAsync(await blob.arrayBuffer(), el, undefined, {
          className: 'docx-preview',
          inWrapper: true,
        })
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof ApiError ? e.message : 'Не удалось загрузить превью')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [constructorId, tenantId, templateId, answers, partiesFields])

  return (
    <div className={className}>
      {loading && (
        <p className="p-6 text-center text-sm text-slate-500">Формирование превью…</p>
      )}
      {error && (
        <p className="p-6 text-center text-sm text-amber-700">{error}</p>
      )}
      <div id={containerId} className="min-h-[320px] overflow-auto bg-white p-2" />
    </div>
  )
}
