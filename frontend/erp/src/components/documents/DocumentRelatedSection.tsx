import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import { normalizeDocumentId, useDocumentNavigation } from '@/hooks/useDocumentNavigation'
import { ExternalLink, Link2 } from 'lucide-react'

interface DocumentRelatedSectionProps {
  documentId: string | null
  compact?: boolean
}

export function DocumentRelatedSection({ documentId, compact = false }: DocumentRelatedSectionProps) {
  const { openRelatedDocument } = useDocumentNavigation()
  const related = useQuery({
    queryKey: ['document-related', documentId],
    queryFn: () => api.getDocumentRelated(documentId!),
    enabled: !!documentId,
    staleTime: 30_000,
  })

  if (!documentId) return null

  const items = (related.data?.items ?? []).filter((item, index, all) =>
    all.findIndex((other) => normalizeDocumentId(other.document_id) === normalizeDocumentId(item.document_id)) === index,
  )
  const currentId = normalizeDocumentId(documentId)

  return (
    <Card className="shrink-0">
      <CardHeader className={cn('flex shrink-0 flex-row items-center justify-between gap-3', compact ? 'pb-2' : 'pb-3')}>
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-slate-500" />
          <CardTitle className={cn(compact ? 'text-sm' : 'text-base')}>Связанные документы</CardTitle>
        </div>
        {items.length > 0 && <Badge>{items.length}</Badge>}
      </CardHeader>
      <CardContent className="space-y-2">
        {related.isLoading ? (
          <p className="text-sm text-slate-500">Загрузка…</p>
        ) : related.isError ? (
          <p className="text-sm text-red-600">Не удалось загрузить связи</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-400">Нет связанных документов</p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => {
              const targetId = normalizeDocumentId(item.document_id)
              const isActive = targetId === currentId
              return (
                <li key={`${item.relation}:${normalizeDocumentId(item.document_id)}`}>
                  <button
                    type="button"
                    disabled={isActive}
                    onClick={() => openRelatedDocument(item.document_id, documentId)}
                    className={cn(
                      'group flex w-full items-start gap-2 rounded-md border px-3 py-2.5 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/30',
                      isActive
                        ? 'cursor-default border-blue-200 bg-blue-50/80'
                        : 'cursor-pointer border-slate-200 bg-slate-50/80 hover:border-blue-200 hover:bg-blue-50/60',
                    )}
                  >
                    <ExternalLink className={cn('mt-0.5 h-4 w-4 shrink-0', isActive ? 'text-blue-600' : 'text-slate-400 group-hover:text-blue-600')} />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={cn(
                            'text-[10px]',
                            item.relation === 'parent'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-slate-100 text-slate-700',
                          )}
                        >
                          {item.relation_label}
                        </Badge>
                        <Badge status={item.status} className="text-[10px]">
                          {item.status.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                      <p className={cn('truncate text-sm font-medium', isActive ? 'text-blue-900' : 'text-slate-900 group-hover:text-blue-900')}>
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {item.contract_number ? `№ ${item.contract_number}` : item.filename}
                        {item.document_kind_label ? ` · ${item.document_kind_label}` : ''}
                      </p>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
