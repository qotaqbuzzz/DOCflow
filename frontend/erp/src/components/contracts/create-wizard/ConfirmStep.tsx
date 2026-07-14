import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { TemplatePreview } from '@/components/documents/TemplatePreview'
import { buildTemplatePreviewState } from '@/lib/legalTemplatePreview'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import { FileType } from 'lucide-react'

interface ConfirmStepProps {
  docType: string
  templateId: string
}

export function ConfirmStep({ docType, templateId }: ConfirmStepProps) {
  const { tenantId, tenant } = useTenant()

  const template = useQuery({
    queryKey: ['legal-template', templateId, tenantId],
    queryFn: () => api.getLegalTemplate(templateId, tenantId!),
    enabled: !!templateId && !!tenantId,
  })

  const previewState = template.data
    ? buildTemplatePreviewState(template.data, tenantId ?? undefined)
    : null

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Проверьте выбор</h2>
        <p className="mt-1 text-sm text-slate-600">
          Убедитесь, что организация, тип договора и шаблон выбраны верно — затем откроется конструктор.
        </p>
      </div>

      <Card className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Организация</p>
            <p className="mt-1 font-medium text-slate-900">{tenant?.name ?? '—'}</p>
            {tenant?.bin && <p className="text-xs text-slate-500">{tenant.bin}</p>}
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Тип договора</p>
            <p className="mt-1 font-medium text-slate-900">{contractDocTypeLabel(docType)}</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Шаблон</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="font-medium text-slate-900">
              {template.data?.title ?? (template.isLoading ? 'Загрузка…' : '—')}
            </p>
            {template.data?.template_format === 'docx' && (
              <Badge className="bg-blue-100 text-blue-800">
                <FileType className="mr-1 inline h-3 w-3" /> Word
              </Badge>
            )}
            {template.data?.is_builtin ? (
              <Badge>Встроенный</Badge>
            ) : (
              <Badge className="bg-emerald-100 text-emerald-800">Свой</Badge>
            )}
          </div>
          {template.data?.description && (
            <p className="mt-1 text-sm text-slate-600">{template.data.description}</p>
          )}
        </div>
      </Card>

      {previewState && (
        <Card className="overflow-hidden p-0">
          <div className="border-b border-slate-100 px-4 py-2 text-sm font-medium text-slate-700">
            Превью шаблона
          </div>
          <TemplatePreview state={previewState} fill className="min-h-[280px] border-0 shadow-none" />
        </Card>
      )}
    </div>
  )
}
