import { useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  useDocumentPreview,
  type DocumentPreviewTarget,
} from '@/context/DocumentPreviewContext'

const SINGLE_CLICK_DELAY_MS = 220

export function normalizeDocumentId(id: string): string {
  const trimmed = id.trim()
  if (!trimmed) return trimmed
  if (trimmed.includes('-')) return trimmed.toLowerCase()
  const compact = trimmed.replace(/[^a-fA-F0-9]/g, '')
  if (compact.length !== 32) return trimmed
  return [
    compact.slice(0, 8),
    compact.slice(8, 12),
    compact.slice(12, 16),
    compact.slice(16, 20),
    compact.slice(20),
  ].join('-').toLowerCase()
}

export function buildDocumentUrl(documentId: string): string {
  return `/documents/${normalizeDocumentId(documentId)}`
}

function isDesktopViewport(): boolean {
  if (typeof window === 'undefined') return true
  return window.matchMedia('(min-width: 1024px)').matches
}

export function useDocumentNavigation() {
  const navigate = useNavigate()
  const { openPreview } = useDocumentPreview()
  const clickTimer = useRef<number | null>(null)

  const openDocumentPage = useCallback(
    (documentId: string) => {
      navigate(buildDocumentUrl(documentId))
    },
    [navigate],
  )

  const openRelatedDocument = useCallback(
    (targetDocumentId: string, currentDocumentId?: string | null) => {
      const target = normalizeDocumentId(targetDocumentId)
      if (!target) return
      if (currentDocumentId && normalizeDocumentId(currentDocumentId) === target) return
      navigate({ pathname: buildDocumentUrl(target), search: '' })
      window.scrollTo({ top: 0, behavior: 'instant' })
    },
    [navigate],
  )

  const openDocumentSidebar = useCallback(
    (target: DocumentPreviewTarget) => {
      openPreview(target)
    },
    [openPreview],
  )

  const bindDocumentRow = useCallback(
    (target: DocumentPreviewTarget) => ({
      onClick: () => {
        if (clickTimer.current) window.clearTimeout(clickTimer.current)
        if (!isDesktopViewport()) {
          openDocumentPage(target.documentId)
          return
        }
        clickTimer.current = window.setTimeout(() => {
          openDocumentSidebar(target)
          clickTimer.current = null
        }, SINGLE_CLICK_DELAY_MS)
      },
      onDoubleClick: () => {
        if (clickTimer.current) {
          window.clearTimeout(clickTimer.current)
          clickTimer.current = null
        }
        openDocumentPage(target.documentId)
      },
    }),
    [openDocumentPage, openDocumentSidebar],
  )

  return { bindDocumentRow, openDocumentPage, openDocumentSidebar, openRelatedDocument }
}
