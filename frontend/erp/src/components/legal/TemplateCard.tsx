import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import type { LegalTemplate } from '@/lib/types'
import { FileType } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface TemplateCardProps {
  template: LegalTemplate
  selected?: boolean
  showBodyPreview?: boolean
  actions: ReactNode
}

export function TemplateCard({ template, selected, showBodyPreview, actions }: TemplateCardProps) {
  const tpl = template
  return (
    <Card
      className={cn(
        'flex flex-col p-4',
        selected && 'border-blue-400 ring-2 ring-blue-100',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-slate-900">{tpl.title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{contractDocTypeLabel(tpl.doc_type)}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge className={tpl.is_builtin ? '' : 'bg-emerald-100 text-emerald-800'}>
            {tpl.is_builtin ? 'Встроенный' : 'Свой'}
          </Badge>
          {tpl.template_format === 'docx' && (
            <Badge className="bg-blue-100 text-blue-800">
              <FileType className="mr-1 inline h-3 w-3" /> Word
            </Badge>
          )}
        </div>
      </div>
      {tpl.description && (
        <p className="mt-2 line-clamp-2 text-sm text-slate-600">{tpl.description}</p>
      )}
      {showBodyPreview && (
        tpl.template_format === 'docx' ? (
          <p className="mt-3 flex-1 text-sm text-slate-600">
            <FileType className="mr-1 inline h-4 w-4 text-blue-600" />
            {tpl.docx_filename ?? 'Файл Word'}
          </p>
        ) : (
          <p className="mt-3 line-clamp-3 flex-1 whitespace-pre-wrap font-mono text-xs text-slate-500">
            {tpl.body_template.slice(0, 180)}
            {tpl.body_template.length > 180 ? '…' : ''}
          </p>
        )
      )}
      <div className="mt-4 border-t border-slate-100 pt-3">{actions}</div>
    </Card>
  )
}
