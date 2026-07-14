import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, downloadDocumentFile } from '@/lib/api'
import { useUser } from '@/context/UserContext'
import {
  canArchiveContract,
  canDeleteContract,
  canEditContract,
} from '@/lib/executor'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs'
import { ConfirmDangerDialog } from '@/components/ui/ConfirmDangerDialog'
import { ContractMetadataSlideOver } from '@/components/contracts/ContractMetadataSlideOver'
import { ContractWorkspace } from '@/components/contracts/ContractWorkspace'
import { ContractOverviewTab } from '@/components/contracts/ContractOverviewTab'
import { ContractHistoryTab } from '@/components/contracts/ContractHistoryTab'
import { EntityRowActions } from '@/components/ui/EntityRowActions'
import { statusLabel } from '@/lib/utils'
import { Archive, Download, Pencil, Trash2 } from 'lucide-react'
import { contractDocTypeFromRegistry } from '@/lib/contractDatasets'
import { buildCreateContractUrl } from '@/lib/navigation'
import type { ContractDetail as ContractDetailData } from '@/lib/types'
import { Card } from '@/components/ui/Card'
import { FileText } from 'lucide-react'

const SECONDARY_TABS = new Set(['overview', 'history'])

export default function ContractDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { currentUser } = useUser()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') ?? 'contract'
  const activeTab = SECONDARY_TABS.has(tabParam) ? tabParam : 'contract'
  const [editOpen, setEditOpen] = useState(false)
  const [danger, setDanger] = useState<'delete' | 'archive' | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['contract', id],
    queryFn: () => api.getContract(id!),
    enabled: !!id,
  })

  const lifecycle = useMutation({
    mutationFn: (archive: boolean) => api.deleteContract(id!, archive),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
      navigate('/contracts')
    },
    onError: (err) => window.alert(err instanceof Error ? err.message : 'Ошибка'),
  })

  const setTab = (tab: string) => {
    const next = new URLSearchParams(searchParams)
    if (tab === 'contract') next.delete('tab')
    else next.set('tab', tab)
    setSearchParams(next, { replace: true })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
        Загрузка…
      </div>
    )
  }

  if (!data || !id) {
    return (
      <div className="space-y-4">
        <Link to="/contracts" className="text-sm text-blue-600 hover:underline">К реестру</Link>
        <p className="text-slate-500">Договор не найден</p>
      </div>
    )
  }

  const role = currentUser?.role
  const status = data.status ?? 'active'
  const title = `Договор № ${data.contract_number ?? data.id.slice(0, 8)}`
  const initialEditMode = searchParams.get('edit') === '1'

  const overflowItems = [
    {
      id: 'metadata',
      label: 'Свойства реестра',
      icon: <Pencil className="h-4 w-4" />,
      hidden: !canEditContract(status, role),
      onClick: () => setEditOpen(true),
    },
    {
      id: 'export',
      label: 'Скачать файл',
      icon: <Download className="h-4 w-4" />,
      hidden: !data.document_id,
      onClick: async () => {
        try {
          await downloadDocumentFile(data.document_id!, data.filename ?? 'document')
        } catch (err) {
          window.alert(err instanceof Error ? err.message : 'Не удалось скачать')
        }
      },
    },
    {
      id: 'archive',
      label: 'Архивировать',
      icon: <Archive className="h-4 w-4" />,
      hidden: !canArchiveContract(status, role),
      onClick: () => setDanger('archive'),
    },
    {
      id: 'delete',
      label: 'Удалить',
      icon: <Trash2 className="h-4 w-4" />,
      variant: 'danger' as const,
      hidden: !canDeleteContract(status, role),
      onClick: () => setDanger('delete'),
    },
  ]

  const headerExtra = (
    <EntityRowActions items={overflowItems} />
  )

  const hintDocType = contractDocTypeFromRegistry({
    contract_subtype: data.contract_subtype,
    admin: data.admin,
    doc_type: (data as ContractDetailData).doc_type,
  }) ?? undefined

  if (data.document_id && activeTab === 'contract') {
    return (
      <>
        <div className="mb-1 flex items-center justify-end gap-2 px-1">
          <Tabs defaultValue="contract" value={activeTab} onValueChange={setTab}>
            <TabsList className="h-8">
              <TabsTrigger value="contract">Договор</TabsTrigger>
              <TabsTrigger value="overview">Обзор</TabsTrigger>
              <TabsTrigger value="history">История</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <ContractWorkspace
          documentId={data.document_id}
          contractId={id}
          title={title}
          subtitle={data.filename ?? undefined}
          backHref="/contracts"
          backLabel="К реестру"
          initialEditMode={initialEditMode}
          hintDocType={hintDocType}
          headerExtra={headerExtra}
        />
        <ContractMetadataSlideOver
          open={editOpen}
          contractId={id}
          initial={{
            contract_number: data.contract_number,
            contract_date: data.contract_date,
            valid_from: data.valid_from,
            valid_until: data.valid_until,
          }}
          onClose={() => setEditOpen(false)}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ['contract', id] })}
        />
        <ConfirmDangerDialog
          open={!!danger}
          title={danger === 'archive' ? 'Архивировать договор?' : 'Удалить договор?'}
          description={danger === 'archive' ? 'Договор будет скрыт из реестра.' : 'Черновик будет помечен как удалённый.'}
          confirmLabel={danger === 'archive' ? 'Архивировать' : 'Удалить'}
          loading={lifecycle.isPending}
          onCancel={() => setDanger(null)}
          onConfirm={() => lifecycle.mutate(danger === 'archive')}
        />
      </>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/contracts" className="text-sm text-blue-600 hover:underline">← К реестру</Link>
          <h1 className="mt-1 text-xl font-bold text-slate-900">{title}</h1>
          {data.status && <Badge status={status} className="mt-2">{statusLabel(status)}</Badge>}
        </div>
        <EntityRowActions items={overflowItems} />
      </div>

      <Tabs defaultValue="contract" value={activeTab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="contract">Договор</TabsTrigger>
          <TabsTrigger value="overview">Обзор</TabsTrigger>
          <TabsTrigger value="history">История</TabsTrigger>
        </TabsList>
        <TabsContent value="contract">
          {!data.document_id ? (
            <Card className="p-6 text-center">
              <FileText className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm text-slate-600">К договору не привязан файл.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Link to={buildCreateContractUrl({ step: 'method' })}>
                  <Button variant="primary">Создать договор</Button>
                </Link>
              </div>
            </Card>
          ) : (
            <ContractWorkspace
              documentId={data.document_id}
              contractId={id}
              title={title}
              initialEditMode={initialEditMode}
              hintDocType={hintDocType}
              headerExtra={headerExtra}
            />
          )}
        </TabsContent>
        <TabsContent value="overview"><ContractOverviewTab data={data} /></TabsContent>
        <TabsContent value="history"><ContractHistoryTab documentId={data.document_id} /></TabsContent>
      </Tabs>

      <ContractMetadataSlideOver
        open={editOpen}
        contractId={id}
        initial={{
          contract_number: data.contract_number,
          contract_date: data.contract_date,
          valid_from: data.valid_from,
          valid_until: data.valid_until,
        }}
        onClose={() => setEditOpen(false)}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ['contract', id] })}
      />

      <ConfirmDangerDialog
        open={!!danger}
        title={danger === 'archive' ? 'Архивировать договор?' : 'Удалить договор?'}
        description={danger === 'archive' ? 'Договор будет скрыт из реестра.' : 'Черновик будет помечен как удалённый.'}
        confirmLabel={danger === 'archive' ? 'Архивировать' : 'Удалить'}
        loading={lifecycle.isPending}
        onCancel={() => setDanger(null)}
        onConfirm={() => lifecycle.mutate(danger === 'archive')}
      />
    </div>
  )
}
