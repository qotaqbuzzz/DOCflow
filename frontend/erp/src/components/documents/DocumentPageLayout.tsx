import { Link } from 'react-router-dom'
import { HorizontalSplitPane } from '@/components/ui/HorizontalSplitPane'
import { VerticalSplitPane } from '@/components/ui/VerticalSplitPane'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'

interface DocumentPageLayoutProps {
  backHref?: string
  backLabel?: string
  onBackClick?: () => void
  header?: ReactNode
  /** Action buttons row — always rendered directly above the main card */
  toolbar?: ReactNode
  left: ReactNode
  right: ReactNode
  rightBottom?: ReactNode
  defaultRightWidth?: number
  minLeft?: number
  minRight?: number
  rightPadding?: boolean
}

export function DocumentPageLayout({
  backHref = '/contracts',
  backLabel = 'К договорам',
  onBackClick,
  header,
  toolbar,
  left,
  right,
  rightBottom,
  defaultRightWidth = 480,
  minLeft = 320,
  minRight = 280,
  rightPadding = true,
}: DocumentPageLayoutProps) {
  return (
    <div className="document-page flex h-[calc(100vh-3.25rem)] min-h-[360px] flex-col gap-1.5">
      <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 pb-1.5">
        {onBackClick ? (
          <button
            type="button"
            onClick={onBackClick}
            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-blue-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{backLabel}</span>
          </button>
        ) : (
          <Link
            to={backHref}
            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-blue-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{backLabel}</span>
          </Link>
        )}
        {header && <div className="min-w-0 flex-1">{header}</div>}
      </div>

      {toolbar && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
          {toolbar}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <HorizontalSplitPane
          defaultRightWidth={defaultRightWidth}
          minLeft={minLeft}
          minRight={minRight}
          left={
            <div className="erp-scroll h-full overflow-y-auto">
              {left}
            </div>
          }
          right={
            rightBottom ? (
              <VerticalSplitPane
                defaultRatio={0.58}
                minTop={160}
                minBottom={160}
                top={
                  <div className={rightPadding ? 'erp-scroll h-full overflow-y-auto p-2' : 'h-full overflow-hidden'}>
                    {right}
                  </div>
                }
                bottom={rightBottom}
              />
            ) : (
              <div className={rightPadding ? 'erp-scroll h-full overflow-y-auto p-2' : 'h-full overflow-hidden'}>
                {right}
              </div>
            )
          }
        />
      </div>
    </div>
  )
}
