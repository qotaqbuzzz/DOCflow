import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { TemplateGrid } from '@/components/legal/TemplateGrid'
import { TemplatePreview } from '@/components/documents/TemplatePreview'
import { buildTemplatePreviewState } from '@/lib/legalTemplatePreview'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import type { LegalTemplate } from '@/lib/types'
import { Eye, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TemplatePickerStepProps {
  docType: string
  selectedTemplateId?: string | null
  onSelect: (template: LegalTemplate) => void
}

export function TemplatePickerStep({ docType, selectedTemplateId, onSelect }: TemplatePickerStepProps) {
  const { tenantId } = useTenant()
  const [search, setSearch] = useState('')
  const [previewTemplate, setPreviewTemplate] = useState<LegalTemplate | null>(null)

  const templates = useQuery({
    queryKey: ['legal-templates', tenantId],
    queryFn: () => api.getLegalTemplates(tenantId!),
    enabled: !!tenantId,
  })

  const filtered = useMemo(() => {
    const items = (templates.data?.items ?? []).filter((t) => t.doc_type === docType)
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q),
    )
  }, [templates.data?.items, docType, search])

  const previewState = previewTemplate
    ? buildTemplatePreviewState(previewTemplate, tenantId ?? undefined)
    : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Выбор шаблона</h2>
          <p className="mt-1 text-sm text-slate-600">
            {contractDocTypeLabel(docType)} — выберите шаблон для создания договора.
          </p>
        </div>
        <div className="w-full sm:w-64">
          <Input
            label="Поиск"
            placeholder="Название шаблона…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {!tenantId && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Выберите организацию в верхней панели.
        </div>
      )}

      <div className={cn('grid gap-4', previewState ? 'lg:grid-cols-2' : '')}>
        <div className="min-w-0">
          <TemplateGrid
            templates={filtered}
            isLoading={templates.isLoading}
            columns="two"
            selectedId={selectedTemplateId}
            emptyDescription={
              search
                ? 'Попробуйте другой запрос'
                : 'Для этого типа договора пока нет шаблонов'
            }
            emptyAction={(
              <Link to="/legal/templates">
                <Button variant="outline">Перейти к шаблонам</Button>
              </Link>
            )}
            renderActions={(tpl, { selected }) => (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setPreviewTemplate(tpl)}>
                  <Eye className="h-3.5 w-3.5" /> Превью
                </Button>
                <Button
                  variant={selected ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => onSelect(tpl)}
                >
                  <FileText className="h-3.5 w-3.5" /> {selected ? 'Выбран' : 'Выбрать'}
                </Button>
              </div>
            )}
          />
        </div>

        {previewState && (
          <Card className="flex min-h-[360px] flex-col overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
              <p className="truncate text-sm font-medium text-slate-800">{previewState.title}</p>
              <Button variant="ghost" size="sm" onClick={() => setPreviewTemplate(null)}>
                Закрыть
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              <TemplatePreview state={previewState} fill className="h-full min-h-[320px] border-0 shadow-none" />
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}
