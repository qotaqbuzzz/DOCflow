import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { SlideOver } from '@/components/ui/SlideOver'
import { EmptyState } from '@/components/ui/EmptyState'
import { CreateCounterpartyForm } from '@/components/counterparties/CreateCounterpartyForm'
import { EntityRowActions } from '@/components/ui/EntityRowActions'
import { ConfirmDangerDialog } from '@/components/ui/ConfirmDangerDialog'
import { canManageCounterparty } from '@/lib/executor'
import { useUser } from '@/context/UserContext'
import { formatDate } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableLoading,
  TableRow,
} from '@/components/ui/Table'
import { Search, ChevronLeft, ChevronRight, RefreshCw, Plus, CheckCircle2, Users, Pencil, Trash2 } from 'lucide-react'

const PAGE_SIZE = 25

export default function Counterparties() {
  const { tenantId } = useTenant()
  const { currentUser } = useUser()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<{ id: string; name: string } | null>(null)

  const list = useQuery({
    queryKey: ['counterparties', tenantId, debouncedSearch, offset],
    queryFn: () =>
      api.getCounterparties({
        tenant_id: tenantId ?? undefined,
        search: debouncedSearch || undefined,
        limit: PAGE_SIZE,
        offset,
      }),
    enabled: !!tenantId,
  })

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteCounterparty(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['counterparties'] })
      setDeleteId(null)
    },
    onError: (err) => window.alert(err instanceof Error ? err.message : 'Cannot delete'),
  })

  const backfill = useMutation({
    mutationFn: api.backfillCounterparties,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['counterparties'] }),
  })

  const total = list.data?.total ?? 0
  const page = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const handleCreateSuccess = (_id: string, legalName: string) => {
    setSuccessMsg(`Created counterparty "${legalName}"`)
  }

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setCreateOpen(true)
      const next = new URLSearchParams(searchParams)
      next.delete('create')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const hasFilters = Boolean(debouncedSearch)

  return (
    <div className="space-y-4">
      {successMsg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {successMsg}
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="cursor-pointer text-xs font-medium text-emerald-700 hover:text-emerald-900"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <Input
              label="Search"
              placeholder="Name or BIN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setDebouncedSearch(search)
                  setOffset(0)
                }
              }}
            />
          </div>
          <Button onClick={() => { setDebouncedSearch(search); setOffset(0) }} variant="primary">
            <Search className="h-4 w-4" /> Search
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Create counterparty
          </Button>
        </div>
        <div className="flex items-center gap-2 pb-0.5">
          <span className="text-sm tabular-nums text-slate-500">{total} total</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => backfill.mutate()}
            loading={backfill.isPending}
          >
            <RefreshCw className="h-4 w-4" /> Backfill
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Legal name</TableHead>
              <TableHead>BIN</TableHead>
              <TableHead>Country</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Sources</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className="w-12 text-right">⋯</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading ? (
              <TableLoading colSpan={7} />
            ) : !list.data?.items.length ? (
              <TableRow>
                <TableCell colSpan={7} className="p-0">
                  <EmptyState
                    icon={Users}
                    title={hasFilters ? 'No counterparties match your search' : 'No counterparties yet'}
                    description={
                      hasFilters
                        ? 'Try a different search term or register a new counterparty.'
                        : 'Register business partners manually or run backfill from approved documents.'
                    }
                    action={
                      <Button onClick={() => setCreateOpen(true)}>
                        <Plus className="h-4 w-4" />
                        Create counterparty
                      </Button>
                    }
                  />
                </TableCell>
              </TableRow>
            ) : (
              list.data.items.map((cp) => (
                <TableRow key={cp.id}>
                  <TableCell>
                    <Link
                      to={`/counterparties/${cp.id}`}
                      className="cursor-pointer font-medium text-blue-700 hover:text-blue-900"
                    >
                      {cp.legal_name}
                    </Link>
                  </TableCell>
                  <TableCell>{cp.bin ?? '—'}</TableCell>
                  <TableCell>{cp.country ?? '—'}</TableCell>
                  <TableCell>{cp.contact_email ?? '—'}</TableCell>
                  <TableCell>{cp.source_count}</TableCell>
                  <TableCell>{formatDate(cp.updated_at)}</TableCell>
                  <TableCell className="text-right">
                    <EntityRowActions
                      items={[
                        {
                          id: 'edit',
                          label: 'Редактировать',
                          icon: <Pencil className="h-4 w-4" />,
                          hidden: !canManageCounterparty(currentUser?.role),
                          onClick: () => window.location.assign(`/counterparties/${cp.id}`),
                        },
                        {
                          id: 'delete',
                          label: 'Удалить',
                          icon: <Trash2 className="h-4 w-4" />,
                          variant: 'danger',
                          hidden: !canManageCounterparty(currentUser?.role),
                          onClick: () => setDeleteId({ id: cp.id, name: cp.legal_name ?? cp.id }),
                        },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>Page {page} of {totalPages} ({total} total)</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}>
            <ChevronLeft className="h-4 w-4" /> Prev
          </Button>
          <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset((o) => o + PAGE_SIZE)}>
            Next <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <ConfirmDangerDialog
        open={!!deleteId}
        title="Удалить контрагента?"
        description={deleteId ? `Контрагент «${deleteId.name}» будет удалён, если нет связанных договоров.` : ''}
        confirmLabel="Удалить"
        loading={remove.isPending}
        onCancel={() => setDeleteId(null)}
        onConfirm={() => { if (deleteId) remove.mutate(deleteId.id) }}
      />

      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Counterparty"
        description="Register a new business partner manually"
        width="md"
      >
        <CreateCounterpartyForm
          onSuccess={handleCreateSuccess}
          onClose={() => setCreateOpen(false)}
        />
      </SlideOver>
    </div>
  )
}
