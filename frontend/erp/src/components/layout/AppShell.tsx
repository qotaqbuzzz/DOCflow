import { cn } from '@/lib/utils'
import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { X } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'
import { DocumentFieldsPanel } from '@/components/documents/DocumentFieldsPanel'
import { TemplatePreview } from '@/components/documents/TemplatePreview'
import { DocumentCommentsSection } from '@/components/documents/DocumentCommentsSection'
import { HorizontalSplitPane } from '@/components/ui/HorizontalSplitPane'
import { VerticalSplitPane } from '@/components/ui/VerticalSplitPane'
import { useDocumentPreview } from '@/context/DocumentPreviewContext'

function isDocumentDetailRoute(pathname: string) {
  return /^\/documents\/[^/]+$/.test(pathname) && pathname !== '/documents/new'
}

function MainWorkspace() {
  const { pathname } = useLocation()
  const compactMain = isDocumentDetailRoute(pathname)

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <TopBar />
      <main className={cn('erp-scroll min-h-0 flex-1 overflow-auto', compactMain ? 'p-1.5' : 'p-4')}>
        <Outlet />
      </main>
    </div>
  )
}

function DocumentPreviewAside({ onClose }: { onClose: () => void }) {
  const { preview, templatePreview } = useDocumentPreview()
  const showDocument = !!preview
  const showTemplate = !showDocument && !!templatePreview

  if (!showDocument && !showTemplate) return null

  const headerTitle = preview?.filename ?? templatePreview?.title ?? 'Preview'
  const headerStatus = preview?.status ?? templatePreview?.docType?.replace(/_/g, ' ')
  const headerCategory = preview?.category ?? templatePreview?.category
  const isWordTemplate = templatePreview?.format === 'docx'

  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-col bg-white">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{headerTitle}</p>
          {(headerStatus || headerCategory) && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {headerStatus && (
                <span className="text-[10px] uppercase tracking-wide text-slate-500">
                  {headerStatus.replace(/_/g, ' ')}
                </span>
              )}
              {headerCategory && (
                <span className="text-[10px] uppercase tracking-wide text-slate-500">
                  {headerCategory}
                </span>
              )}
              {isWordTemplate && (
                <span className="text-[10px] uppercase tracking-wide text-blue-600">Word</span>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer shrink-0 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close panel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden p-2">
        {showDocument ? (
          <VerticalSplitPane
            defaultRatio={0.58}
            minTop={140}
            minBottom={180}
            top={
              <DocumentFieldsPanel
                documentId={preview.documentId}
                category={preview.category}
                documentStatus={preview.status}
                compact
                fill
              />
            }
            bottom={
              <DocumentCommentsSection
                documentId={preview.documentId}
                compact
                fill
              />
            }
          />
        ) : (
          <TemplatePreview
            state={templatePreview!}
            fill
            className="h-full border-0 shadow-none"
          />
        )}
      </div>
    </aside>
  )
}

function isFullPageDocumentRoute(pathname: string, search: string) {
  if (pathname.startsWith('/documents/') && pathname !== '/documents/new') return true
  if (pathname === '/contracts/new') {
    const mode = new URLSearchParams(search).get('mode')
    return mode === 'template' || mode === 'upload' || mode === 'text'
  }
  if (pathname.startsWith('/legal/')) return true
  return false
}

export function AppShell() {
  const { pathname, search } = useLocation()
  const { preview, templatePreview, closePreview, closeDocumentPreview } = useDocumentPreview()
  const fullPageDocument = isFullPageDocumentRoute(pathname, search)
  const showAside = !fullPageDocument && (!!preview || !!templatePreview)

  useEffect(() => {
    closeDocumentPreview()
  }, [pathname, closeDocumentPreview])

  return (
    <div className="flex h-full min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {showAside ? (
          <>
            <div className="hidden h-full min-h-0 w-full overflow-hidden lg:block">
              <HorizontalSplitPane
                defaultRightWidth={520}
                minLeft={320}
                minRight={280}
                left={<MainWorkspace />}
                right={<DocumentPreviewAside onClose={closePreview} />}
              />
            </div>
            <div className="flex h-full min-h-0 w-full flex-col overflow-hidden lg:hidden">
              <MainWorkspace />
            </div>
          </>
        ) : (
          <MainWorkspace />
        )}
      </div>
    </div>
  )
}
