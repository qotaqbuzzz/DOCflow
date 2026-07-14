import { cn } from '@/lib/utils'
import { Check, ChevronRight } from 'lucide-react'

export interface PipelineStep {
  id: string
  label: string
  count?: number
  status: 'complete' | 'active' | 'pending' | 'warning'
}

interface WorkflowPipelineProps {
  steps: PipelineStep[]
}

const statusStyles = {
  complete: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  active: 'border-blue-300 bg-blue-50 text-blue-700 ring-2 ring-blue-100',
  pending: 'border-slate-200 bg-white text-slate-500',
  warning: 'border-amber-200 bg-amber-50 text-amber-700',
}

export function WorkflowPipeline({ steps }: WorkflowPipelineProps) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Document Pipeline
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {steps.map((step, idx) => (
          <div key={step.id} className="flex items-center gap-2">
            <div
              className={cn(
                'flex min-w-[120px] cursor-default flex-col rounded-md border px-3 py-2 transition-colors',
                statusStyles[step.status],
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">{step.label}</span>
                {step.status === 'complete' && <Check className="h-3.5 w-3.5 shrink-0" />}
              </div>
              {step.count != null && (
                <span className="mt-0.5 text-lg font-bold tabular-nums">{step.count}</span>
              )}
            </div>
            {idx < steps.length - 1 && (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
