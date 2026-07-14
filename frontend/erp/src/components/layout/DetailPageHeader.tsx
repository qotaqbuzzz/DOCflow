import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { EntityRowActions, type EntityActionItem } from '@/components/ui/EntityRowActions'

interface DetailPageHeaderProps {
  backTo: string
  backLabel?: string
  title: ReactNode
  subtitle?: ReactNode
  statusBadge?: ReactNode
  primaryAction?: ReactNode
  secondaryActions?: ReactNode[]
  overflowItems?: EntityActionItem[]
}

export function DetailPageHeader({
  backTo,
  backLabel = 'Назад',
  title,
  subtitle,
  statusBadge,
  primaryAction,
  secondaryActions,
  overflowItems,
}: DetailPageHeaderProps) {
  return (
    <div className="space-y-4">
      <Link to={backTo} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
        <ArrowLeft className="h-4 w-4" />
        {backLabel}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">{title}</h2>
            {statusBadge}
          </div>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {secondaryActions?.map((action, i) => (
            <span key={i}>{action}</span>
          ))}
          {primaryAction}
          {overflowItems && overflowItems.length > 0 && <EntityRowActions items={overflowItems} />}
        </div>
      </div>
    </div>
  )
}
