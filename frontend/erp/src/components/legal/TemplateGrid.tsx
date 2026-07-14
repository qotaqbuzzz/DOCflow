import { EmptyState } from '@/components/ui/EmptyState'
import { dedupeTemplates } from '@/lib/legalTemplatePreview'
import type { LegalTemplate } from '@/lib/types'
import { Scale } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'
import { TemplateCard } from './TemplateCard'

export type TemplateGridColumns = 'two' | 'three'

interface TemplateGridProps {
  templates: LegalTemplate[]
  isLoading?: boolean
  columns?: TemplateGridColumns
  selectedId?: string | null
  showBodyPreview?: boolean
  emptyTitle?: string
  emptyDescription?: string
  emptyAction?: ReactNode
  renderActions: (template: LegalTemplate, opts: { selected: boolean }) => ReactNode
}

export function TemplateGrid({
  templates,
  isLoading,
  columns = 'three',
  selectedId,
  showBodyPreview = false,
  emptyTitle = 'Шаблоны не найдены',
  emptyDescription = 'Попробуйте другой запрос',
  emptyAction,
  renderActions,
}: TemplateGridProps) {
  const items = dedupeTemplates(templates)

  if (isLoading) {
    return <p className="text-sm text-slate-500">Загрузка шаблонов…</p>
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Scale}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    )
  }

  return (
    <div
      className={cn(
        'grid gap-3',
        columns === 'two' ? 'sm:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3',
        columns === 'three' && 'gap-4',
      )}
    >
      {items.map((tpl) => {
        const selected = selectedId === tpl.id
        return (
          <TemplateCard
            key={tpl.id}
            template={tpl}
            selected={selected}
            showBodyPreview={showBodyPreview}
            actions={renderActions(tpl, { selected })}
          />
        )
      })}
    </div>
  )
}
