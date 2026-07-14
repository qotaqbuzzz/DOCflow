import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { cn, formatDate } from '@/lib/utils'
import { MessageSquare, Send } from 'lucide-react'

interface DocumentCommentsSectionProps {
  documentId: string | null
  compact?: boolean
  fill?: boolean
}

export function DocumentCommentsSection({ documentId, compact = false, fill = false }: DocumentCommentsSectionProps) {
  const queryClient = useQueryClient()
  const [body, setBody] = useState('')

  const comments = useQuery({
    queryKey: ['document-comments', documentId],
    queryFn: () => api.getDocumentComments(documentId!, { limit: 50 }),
    enabled: !!documentId,
  })

  const createMutation = useMutation({
    mutationFn: (text: string) => api.createDocumentComment(documentId!, { body: text }),
    onSuccess: () => {
      setBody('')
      queryClient.invalidateQueries({ queryKey: ['document-comments', documentId] })
    },
  })

  if (!documentId) return null

  const items = comments.data?.items ?? []
  const total = comments.data?.total ?? 0

  const handleSubmit = () => {
    const trimmed = body.trim()
    if (!trimmed) return
    createMutation.mutate(trimmed)
  }

  return (
    <Card className={cn(fill && 'flex h-full min-h-0 flex-col overflow-hidden')}>
      <CardHeader className={cn('flex shrink-0 flex-row items-center justify-between gap-3', compact ? 'pb-2' : 'pb-3')}>
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-slate-500" />
          <CardTitle className={cn(compact ? 'text-sm' : 'text-base')}>Comments</CardTitle>
        </div>
        {total > 0 && <Badge>{total}</Badge>}
      </CardHeader>
      <CardContent className={cn('space-y-3', fill && 'flex min-h-0 flex-1 flex-col overflow-hidden')}>
        {comments.isLoading ? (
          <p className="text-sm text-slate-500">Loading comments...</p>
        ) : comments.isError ? (
          <p className="text-sm text-red-600">Failed to load comments.</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-400">No comments yet.</p>
        ) : (
          <ul
            className={cn(
              'space-y-3 overflow-y-auto pr-1',
              fill ? 'min-h-0 flex-1' : compact ? 'max-h-48' : 'max-h-64',
            )}
          >
            {items.map((comment) => (
              <li key={comment.id} className="rounded-md border border-slate-100 bg-slate-50/80 px-3 py-2.5">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">{comment.author}</span>
                  <time className="text-[10px] text-slate-400">{formatDate(comment.created_at)}</time>
                </div>
                <p className="whitespace-pre-wrap text-sm text-slate-800">{comment.body}</p>
              </li>
            ))}
          </ul>
        )}

        <div className={cn('space-y-2 border-t border-slate-100 pt-3', fill && 'shrink-0')}>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Add a comment..."
            rows={compact ? 2 : 3}
            className="w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit()
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">Cmd+Enter to post</span>
            <Button
              size="sm"
              onClick={handleSubmit}
              loading={createMutation.isPending}
              disabled={!body.trim()}
            >
              <Send className="h-3.5 w-3.5" /> Add comment
            </Button>
          </div>
          {createMutation.isError && (
            <p className="text-xs text-red-600">
              {createMutation.error instanceof Error ? createMutation.error.message : 'Failed to post comment'}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
