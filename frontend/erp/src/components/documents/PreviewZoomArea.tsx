import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { cn } from '@/lib/utils'

export const MIN_PREVIEW_ZOOM = 0.5
export const MAX_PREVIEW_ZOOM = 4
const ZOOM_STEP = 0.25

export function clampPreviewZoom(value: number) {
  return Math.min(MAX_PREVIEW_ZOOM, Math.max(MIN_PREVIEW_ZOOM, Math.round(value * 1000) / 1000))
}

interface PreviewZoomAreaProps {
  cacheKey: string
  children: ReactNode
  className?: string
  contentClassName?: string
}

export function PreviewZoomArea({
  cacheKey,
  children,
  className,
  contentClassName,
}: PreviewZoomAreaProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef(1)
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    zoomRef.current = 1
    setZoom(1)
    scrollRef.current?.scrollTo(0, 0)
  }, [cacheKey])

  const applyZoom = useCallback((nextZoom: number, anchor?: { x: number; y: number }) => {
    const el = scrollRef.current
    if (!el) return

    const oldZoom = zoomRef.current
    const clamped = clampPreviewZoom(nextZoom)
    if (clamped === oldZoom) return

    const rect = el.getBoundingClientRect()
    const pointerX = anchor?.x ?? rect.width / 2
    const pointerY = anchor?.y ?? rect.height / 2
    const ratio = clamped / oldZoom

    el.scrollLeft = (el.scrollLeft + pointerX) * ratio - pointerX
    el.scrollTop = (el.scrollTop + pointerY) * ratio - pointerY

    zoomRef.current = clamped
    setZoom(clamped)
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return

      e.preventDefault()
      const oldZoom = zoomRef.current
      const nextZoom = clampPreviewZoom(oldZoom * (1 - e.deltaY * 0.0012))
      if (nextZoom === oldZoom) return

      const rect = el.getBoundingClientRect()
      applyZoom(nextZoom, {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      })
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [cacheKey, applyZoom])

  const zoomIn = () => applyZoom(zoomRef.current + ZOOM_STEP)
  const zoomOut = () => applyZoom(zoomRef.current - ZOOM_STEP)
  const resetZoom = () => {
    zoomRef.current = 1
    setZoom(1)
    scrollRef.current?.scrollTo(0, 0)
  }

  return (
    <div className={cn('relative h-full min-h-0', className)}>
      <div
        ref={scrollRef}
        className="erp-scroll h-full min-h-0 overflow-auto bg-slate-100"
        title="Ctrl + scroll to zoom"
      >
        <div
          className={cn('origin-top-left', contentClassName)}
          style={{
            width: `${zoom * 100}%`,
            height: `${zoom * 100}%`,
            minWidth: '100%',
            minHeight: '100%',
          }}
        >
          {children}
        </div>
      </div>

      <div className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-md border border-slate-200 bg-white/95 p-0.5 shadow-sm backdrop-blur-sm">
        <button
          type="button"
          onClick={zoomOut}
          disabled={zoom <= MIN_PREVIEW_ZOOM}
          className="cursor-pointer rounded p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          className="min-w-[3rem] cursor-pointer rounded px-1 py-1.5 text-[11px] font-medium tabular-nums text-slate-700 transition-colors hover:bg-slate-100"
          aria-label="Reset zoom"
          title="Reset zoom"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={zoomIn}
          disabled={zoom >= MAX_PREVIEW_ZOOM}
          className="cursor-pointer rounded p-1.5 text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          className="cursor-pointer rounded p-1.5 text-slate-500 transition-colors hover:bg-slate-100"
          aria-label="Fit to view"
          title="Fit to view"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
