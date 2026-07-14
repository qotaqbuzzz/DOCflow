import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface HorizontalSplitPaneProps {
  left: ReactNode
  right: ReactNode
  defaultRightWidth?: number
  minLeft?: number
  minRight?: number
  className?: string
}

export function HorizontalSplitPane({
  left,
  right,
  defaultRightWidth = 480,
  minLeft = 320,
  minRight = 280,
  className,
}: HorizontalSplitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [rightWidth, setRightWidth] = useState(defaultRightWidth)
  const dragging = useRef(false)

  const updateWidth = useCallback(
    (clientX: number) => {
      const container = containerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const separator = 10
      const next = rect.right - clientX
      const maxRight = rect.width - minLeft - separator
      setRightWidth(Math.max(minRight, Math.min(maxRight, next)))
    },
    [minLeft, minRight],
  )

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return
      e.preventDefault()
      updateWidth(e.clientX)
    }
    const onUp = () => {
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [updateWidth])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    e.preventDefault()
    updateWidth(e.clientX)
  }

  return (
    <div ref={containerRef} className={cn('flex h-full min-h-0 w-full', className)}>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{left}</div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize main content and document panel"
        aria-valuenow={rightWidth}
        className="group relative z-20 flex w-2.5 shrink-0 cursor-col-resize touch-none items-center justify-center border-x border-slate-200 bg-slate-50 transition-colors hover:bg-slate-100 active:bg-slate-200"
        onPointerDown={onPointerDown}
      >
        <div className="h-12 w-1 rounded-full bg-slate-300 transition-colors group-hover:bg-slate-400 group-active:bg-slate-500" />
      </div>
      <div
        className="min-h-0 shrink-0 overflow-hidden border-l border-slate-200"
        style={{ width: rightWidth }}
      >
        {right}
      </div>
    </div>
  )
}
