import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface StatCardProps {
  label: string
  value: string | number
  icon: LucideIcon
  accent?: string
  hint?: string
  action?: ReactNode
}

export function StatCard({ label, value, icon: Icon, accent, hint, action }: StatCardProps) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-slate-300">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={cn('rounded-lg p-2.5', accent ?? 'bg-slate-100 text-slate-600')}>
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
            {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
    </div>
  )
}
