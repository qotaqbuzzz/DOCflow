import { useCallback, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface VerticalSplitPaneProps {
  top: ReactNode
  bottom: ReactNode
  defaultRatio?: number
  minTop?: number
  minBottom?: number
  className?: string
}

export function VerticalSplitPane({
  top,
  bottom,
  defaultRatio = 0.55,
  minTop = 120,
  minBottom = 160,
  className,
}: VerticalSplitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(defaultRatio)
  const dragging = useRef(false)

  const updateRatio = useCallback(
    (clientY: number) => {
      const container = containerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const topPx = Math.max(minTop, Math.min(rect.height - minBottom, clientY - rect.top))
      setRatio(topPx / rect.height)
    },
    [minTop, minBottom],
  )

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    updateRatio(e.clientY)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    updateRatio(e.clientY)
  }

  const stopDragging = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = false
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  return (
    <div ref={containerRef} className={cn('flex h-full min-h-0 flex-col', className)}>
      <div className="min-h-0 overflow-hidden" style={{ flex: `${ratio} 1 0%` }}>
        {top}
      </div>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize preview and comments"
        aria-valuenow={Math.round(ratio * 100)}
        className="group relative z-10 flex h-2.5 shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-slate-200 bg-slate-50 transition-colors hover:bg-slate-100 active:bg-slate-200"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDragging}
        onPointerCancel={stopDragging}
      >
        <div className="h-1 w-12 rounded-full bg-slate-300 transition-colors group-hover:bg-slate-400 group-active:bg-slate-500" />
      </div>
      <div className="min-h-0 overflow-hidden" style={{ flex: `${1 - ratio} 1 0%` }}>
        {bottom}
      </div>
    </div>
  )
}
