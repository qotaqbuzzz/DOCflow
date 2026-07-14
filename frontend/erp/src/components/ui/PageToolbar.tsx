import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

interface PageToolbarProps {
  children: ReactNode
  className?: string
  trailing?: ReactNode
}

export function PageToolbar({ children, className, trailing }: PageToolbarProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm',
        className,
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">{children}</div>
        {trailing && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0">
            {trailing}
          </div>
        )}
      </div>
    </div>
  )
}
