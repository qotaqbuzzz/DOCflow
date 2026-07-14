import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, downloadDocumentFile } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { useUser } from '@/context/UserContext'
import { canArchiveContract, canDeleteContract, canEditContract, canEditContractDraft, buildContractDraftEditUrl } from '@/lib/executor'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs'
import { ConfirmDangerDialog } from '@/components/ui/ConfirmDangerDialog'
import { EntityRowActions } from '@/components/ui/EntityRowActions'
import { ContractMetadataSlideOver } from '@/components/contracts/ContractMetadataSlideOver'
import { formatNumber, statusLabel } from '@/lib/utils'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableLoading, TableRow } from '@/components/ui/Table'
import { PageToolbar } from '@/components/ui/PageToolbar'
import { buildCreateContractUrl } from '@/lib/navigation'
import { Search, ChevronLeft, ChevronRight, Plus, ExternalLink, AlertTriangle, Pencil, Download, Archive, Trash2 } from 'lucide-react'

const PAGE_SIZE = 25
type DangerAction = { type: 'delete' | 'archive'; contractId: string; label: string }

export default function Contracts() {
  const { tenantId } = useTenant()
  const { currentUser } = useUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabFromUrl = searchParams.get('tab') === 'pipeline' ? 'pipeline' : 'registered'
  const [tab, setTab] = useState<'registered' | 'pipeline'>(tabFromUrl)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [editContract, setEditContract] = useState<Record<string, unknown> | null>(null)
  const [dangerAction, setDangerAction] = useState<DangerAction | null>(null)

  useEffect(() => { setTab(tabFromUrl) }, [tabFromUrl])

  const changeTab = (next: 'registered' | 'pipeline') => {
    setTab(next); setOffset(0)
    const params = new URLSearchParams(searchParams)
    if (next === 'pipeline') params.set('tab', 'pipeline'); else params.delete('tab')
    setSearchParams(params, { replace: true })
  }

  const registered = useQuery({
    queryKey: ['contracts', 'registered', tenantId, currentUser?.id, debouncedSearch, offset],
    queryFn: () => api.getContracts({ tenant_id: tenantId ?? undefined, search: debouncedSearch || undefined, limit: PAGE_SIZE, offset }),
    enabled: tab === 'registered' && !!tenantId,
  })
  const pipeline = useQuery({
    queryKey: ['contracts', 'pipeline', tenantId, currentUser?.id, debouncedSearch, offset],
    queryFn: () => api.getContractPipeline({ tenant_id: tenantId ?? undefined, search: debouncedSearch || undefined, limit: PAGE_SIZE, offset }),
    enabled: tab === 'pipeline' && !!tenantId,
  })
  const lifecycle = useMutation({
    mutationFn: ({ id, archive }: { id: string; archive: boolean }) => api.deleteContract(id, archive),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['contracts'] }); setDangerAction(null) },
    onError: (err) => window.alert(err instanceof Error ? err.message : 'Ошибка'),
  })

  const list = tab === 'registered' ? registered : pipeline
  const total = list.data?.total ?? 0
  const page = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const applySearch = () => { setDebouncedSearch(search); setOffset(0) }

  return (
    <div className="space-y-4">
      <PageToolbar>
        <div className="min-w-[200px] flex-1">
          <Input label="Поиск" placeholder="Номер договора..." value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applySearch()} />
        </div>
        <Button onClick={applySearch} variant="primary"><Search className="h-4 w-4" /> Найти</Button>
        <Link to={buildCreateContractUrl()}><Button variant="primary"><Plus className="h-4 w-4" /> Создать договор</Button></Link>
        <Link to="/contracts/expiring"><Button variant="outline"><AlertTriangle className="h-4 w-4" /> На завершении</Button></Link>
      </PageToolbar>
      <Tabs defaultValue="registered" value={tab} onValueChange={(v) => changeTab(v as 'registered' | 'pipeline')}>
        <TabsList>
          <TabsTrigger value="registered">Реестр договоров</TabsTrigger>
          <TabsTrigger value="pipeline">В работе</TabsTrigger>
        </TabsList>
        <p className="text-sm text-slate-600">{tab === 'registered' ? 'Зарегистрированные договоры и черновики после извлечения полей.' : 'Входящие документы в обработке (OCR, классификация) до появления в реестре.'}</p>
        <TabsContent value="registered">
          {!tenantId ? <p className="text-sm text-slate-500">Выберите организацию для просмотра реестра договоров.</p> : (
            <ContractTable list={list as { isLoading: boolean; data?: { items: Array<Record<string, unknown>>; total: number } }} tab="registered" role={currentUser?.role} onEdit={setEditContract} onEditDraft={(docId) => navigate(buildContractDraftEditUrl(docId)!)} onArchive={(id, label) => setDangerAction({ type: 'archive', contractId: id, label })} onDelete={(id, label) => setDangerAction({ type: 'delete', contractId: id, label })} />
          )}
        </TabsContent>
        <TabsContent value="pipeline">
          {!tenantId ? <p className="text-sm text-slate-500">Выберите tenant для просмотра договоров в работе.</p> : <ContractTable list={list as { isLoading: boolean; data?: { items: Array<Record<string, unknown>>; total: number } }} tab="pipeline" role={currentUser?.role} />}
        </TabsContent>
      </Tabs>
      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>Стр. {page} из {totalPages} ({total} всего)</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}><ChevronLeft className="h-4 w-4" /> Назад</Button>
          <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset((o) => o + PAGE_SIZE)}>Далее <ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
      {editContract && (
        <ContractMetadataSlideOver open contractId={String(editContract.id)} initial={{ contract_number: editContract.contract_number as string | null, contract_date: editContract.contract_date as string | null, valid_from: editContract.valid_from as string | null, valid_until: editContract.valid_until as string | null }} onClose={() => setEditContract(null)} onSaved={() => queryClient.invalidateQueries({ queryKey: ['contracts'] })} />
      )}
      <ConfirmDangerDialog open={!!dangerAction} title={dangerAction?.type === 'archive' ? 'Архивировать договор?' : 'Удалить договор?'} description={dangerAction ? `${dangerAction.type === 'archive' ? 'Договор будет скрыт из реестра' : 'Черновик будет удалён'}: ${dangerAction.label}` : ''} confirmLabel={dangerAction?.type === 'archive' ? 'Архивировать' : 'Удалить'} loading={lifecycle.isPending} onCancel={() => setDangerAction(null)} onConfirm={() => { if (dangerAction) lifecycle.mutate({ id: dangerAction.contractId, archive: dangerAction.type === 'archive' }) }} />
    </div>
  )
}

function OpenDocumentButton({ documentId, docType, disabled }: { documentId?: string; docType?: string | null; disabled?: boolean }) {
  if (!documentId || disabled) return <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled><ExternalLink className="h-3.5 w-3.5" /> Открыть документ</Button>
  const href = docType ? `/documents/${documentId}?doc_type=${encodeURIComponent(docType)}` : `/documents/${documentId}`
  return <Link to={href} onClick={(e) => e.stopPropagation()}><Button variant="outline" size="sm" className="h-7 px-2 text-xs"><ExternalLink className="h-3.5 w-3.5" /> Открыть документ</Button></Link>
}

function ContractTable({ list, tab, role, onEdit, onArchive, onDelete }: { list: { isLoading: boolean; data?: { items: Array<Record<string, unknown>>; total: number } }; tab: 'registered' | 'pipeline'; role?: string; onEdit?: (c: Record<string, unknown>) => void; onEditDraft?: (documentId: string) => void; onArchive?: (id: string, label: string) => void; onDelete?: (id: string, label: string) => void }) {
  const navigate = useNavigate()
  const colSpan = tab === 'registered' ? 8 : 5
  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader><TableRow><TableHead>Номер</TableHead><TableHead>Дата</TableHead>{tab === 'registered' ? (<><TableHead>Продавец</TableHead><TableHead>Покупатель</TableHead><TableHead>Сумма</TableHead><TableHead>Статус</TableHead></>) : (<><TableHead>Файл</TableHead><TableHead>Статус</TableHead></>)}<TableHead>Документ</TableHead><TableHead className="w-12 text-right">⋯</TableHead></TableRow></TableHeader>
        <TableBody>
          {list.isLoading ? <TableLoading colSpan={colSpan} /> : !list.data?.items.length ? <TableEmpty colSpan={colSpan} /> : list.data.items.map((c) => {
            const id = String(c.id); const status = String(c.status ?? ''); const documentId = String((c as { document_id?: string }).document_id ?? (tab === 'pipeline' ? c.id : '')) || undefined; const label = String(c.contract_number ?? c.id).slice(0, 40)
            const showEdit = tab === 'registered' && canEditContract(status, role); const showArchive = tab === 'registered' && canArchiveContract(status, role); const showDelete = tab === 'registered' && canDeleteContract(status, role)
            return (
              <TableRow key={id}>
                <TableCell>{tab === 'registered' ? <Link to={`/contracts/${id}`} className="font-medium text-blue-700 hover:underline" onClick={(e) => e.stopPropagation()}>{label.slice(0, 24)}</Link> : <Link to={`/documents/${documentId}`} className="font-medium text-blue-700 hover:underline" onClick={(e) => e.stopPropagation()}>{String((c as { contract_number?: string }).contract_number ?? (c as { filename?: string }).filename ?? c.id).slice(0, 24)}</Link>}</TableCell>
                <TableCell>{String(c.contract_date ?? (c as { created_at?: string }).created_at ?? '—').slice(0, 10)}</TableCell>
                {tab === 'registered' ? (<><TableCell className="max-w-[140px] truncate">{String(c.seller ?? '—')}</TableCell><TableCell className="max-w-[140px] truncate">{String(c.buyer ?? '—')}</TableCell><TableCell>{c.total_amount != null ? `${formatNumber(Number(c.total_amount))} ${String(c.currency ?? '')}` : '—'}</TableCell><TableCell>{c.status ? <Badge status={status}>{statusLabel(status)}</Badge> : '—'}</TableCell></>) : (<><TableCell className="max-w-[180px] truncate">{String((c as { filename?: string }).filename ?? '—')}</TableCell><TableCell><Badge status={status}>{statusLabel(status)}</Badge></TableCell></>)}
                <TableCell><OpenDocumentButton documentId={documentId} docType={String((c as { doc_type?: string; contract_subtype?: string }).doc_type ?? (c as { contract_subtype?: string }).contract_subtype ?? '') || undefined} disabled={tab === 'registered' && !(c as { document_id?: string }).document_id} /></TableCell>
                <TableCell className="text-right"><EntityRowActions items={[{ id: 'open', label: tab === 'registered' ? 'Открыть карточку' : 'Открыть документ', icon: <ExternalLink className="h-4 w-4" />, onClick: () => navigate(tab === 'registered' ? `/contracts/${id}` : `/documents/${documentId}`) }, { id: 'edit-draft', label: 'Редактировать черновик', icon: <Pencil className="h-4 w-4" />, hidden: !canEditContractDraft(status, role, documentId), onClick: () => { const url = buildContractDraftEditUrl(documentId, tab === 'registered' ? id : undefined); if (url) navigate(url) } }, { id: 'edit-meta', label: 'Свойства реестра', icon: <Pencil className="h-4 w-4" />, hidden: !showEdit || canEditContractDraft(status, role, documentId), onClick: () => onEdit?.(c) }, { id: 'export', label: 'Скачать DOCX/PDF', icon: <Download className="h-4 w-4" />, hidden: !documentId, onClick: async () => { try { await downloadDocumentFile(documentId!, String((c as { filename?: string }).filename ?? 'document')) } catch (err) { window.alert(err instanceof Error ? err.message : 'Не удалось скачать') } } }, { id: 'archive', label: 'Архивировать', icon: <Archive className="h-4 w-4" />, hidden: !showArchive, onClick: () => onArchive?.(id, label) }, { id: 'delete', label: 'Удалить', icon: <Trash2 className="h-4 w-4" />, variant: 'danger', hidden: !showDelete, onClick: () => onDelete?.(id, label) }]} /></TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </Card>
  )
}
