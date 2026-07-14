import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { formatDate } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableLoading,
  TableRow,
} from '@/components/ui/Table'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const PAGE_SIZE = 25

const ACTION_LABELS: Record<string, string> = {
  create: 'Создание',
  upload: 'Загрузка',
  approve: 'Утверждение',
  reject: 'Отклонение',
  edit: 'Изменение',
  reclassify: 'Переклассификация',
  dispatch: 'Отправка',
}

interface ContractHistoryTabProps {
  documentId?: string | null
}

export function ContractHistoryTab({ documentId }: ContractHistoryTabProps) {
  const [offset, setOffset] = useState(0)

  const events = useQuery({
    queryKey: ['audit-events', 'document', documentId, offset],
    queryFn: () =>
      api.getAuditEvents({
        entity_type: 'document',
        entity_id: documentId!,
        limit: PAGE_SIZE,
        offset,
      }),
    enabled: !!documentId,
  })

  if (!documentId) {
    return (
      <Card className="p-6 text-center text-sm text-slate-500">
        История появится после привязки документа к договору.
      </Card>
    )
  }

  const total = events.data?.total ?? 0
  const page = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Время</TableHead>
              <TableHead>Действие</TableHead>
              <TableHead>Исполнитель</TableHead>
              <TableHead>Детали</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.isLoading ? (
              <TableLoading colSpan={4} />
            ) : !events.data?.items.length ? (
              <TableEmpty colSpan={4} message="Событий пока нет" />
            ) : (
              events.data.items.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatDate(e.created_at)}
                  </TableCell>
                  <TableCell>
                    <Badge status={e.action}>
                      {ACTION_LABELS[e.action] ?? e.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm">{e.actor ?? '—'}</TableCell>
                  <TableCell className="max-w-md truncate font-mono text-xs text-slate-500">
                    {e.diff_json ? JSON.stringify(e.diff_json) : '—'}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>Стр. {page} из {totalPages} ({total} всего)</span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
            >
              <ChevronLeft className="h-4 w-4" /> Назад
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
            >
              Далее <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
