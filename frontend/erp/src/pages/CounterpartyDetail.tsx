import { useParams, Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '@/lib/api'
import { counterpartyDetailToForm } from '@/lib/counterpartyForm'
import { resolveCounterpartySignatory } from '@/lib/counterpartySignatory'
import { useDocumentPreview } from '@/context/DocumentPreviewContext'
import { useDocumentNavigation } from '@/hooks/useDocumentNavigation'
import { cn, formatDate } from '@/lib/utils'
import { countryDisplayLabel, entityTypeDisplayLabel } from '@/lib/fieldSelectOptions'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { SlideOver } from '@/components/ui/SlideOver'
import { CreateCounterpartyForm } from '@/components/counterparties/CreateCounterpartyForm'
import { ConfirmDangerDialog } from '@/components/ui/ConfirmDangerDialog'
import { DetailPageHeader } from '@/components/layout/DetailPageHeader'
import { canManageCounterparty } from '@/lib/executor'
import { useUser } from '@/context/UserContext'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { Pencil, Trash2 } from 'lucide-react'

const ROLE_LABELS: Record<string, string> = {
  seller: 'Продавец',
  buyer: 'Покупатель',
  lessor: 'Арендодатель',
  lessee: 'Арендатор',
}

function formatCounterpartyRole(role: string | null | undefined): string {
  if (!role) return '—'
  return ROLE_LABELS[role] ?? role
}

const CATEGORY_LABELS: Record<string, string> = {
  legal: 'Юридический',
  accounting: 'Бухгалтерия',
  bank: 'Банковский',
  manual: 'Вручную',
}

function formatSourceCategory(category: string): string {
  return CATEGORY_LABELS[category] ?? category
}

export default function CounterpartyDetail() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const { preview } = useDocumentPreview()
  const { bindDocumentRow } = useDocumentNavigation()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const navigate = useNavigate()
  const { currentUser } = useUser()
  const remove = useMutation({
    mutationFn: () => api.deleteCounterparty(id!),
    onSuccess: () => navigate('/counterparties'),
    onError: (err) => window.alert(err instanceof Error ? err.message : 'Не удалось удалить'),
  })

  const { data, isLoading } = useQuery({
    queryKey: ['counterparty', id],
    queryFn: () => api.getCounterparty(id!),
    enabled: !!id,
  })

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
        Загрузка…
      </div>
    )
  }

  if (!data) {
    return <p className="text-slate-500">Контрагент не найден</p>
  }

  const directorName = resolveCounterpartySignatory(data)

  return (
    <div className="space-y-6">
      <DetailPageHeader
        backTo="/counterparties"
        backLabel="К списку"
        title={data.legal_name ?? 'Контрагент'}
        subtitle={`БИН ${data.bin ?? '—'} · ${countryDisplayLabel(data.country) || '—'}`}
        primaryAction={
          canManageCounterparty(currentUser?.role) ? (
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" /> Редактировать
            </Button>
          ) : undefined
        }
        overflowItems={[
          {
            id: 'delete',
            label: 'Удалить',
            icon: <Trash2 className="h-4 w-4" />,
            variant: 'danger',
            hidden: !canManageCounterparty(currentUser?.role) || data.linked_contracts.length > 0,
            onClick: () => setDeleteOpen(true),
          },
        ]}
      />

      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">Профиль</TabsTrigger>
          <TabsTrigger value="sources">Источники ({data.sources.length})</TabsTrigger>
          <TabsTrigger value="contracts">Договоры ({data.linked_contracts.length})</TabsTrigger>
          <TabsTrigger value="raw">Сырые данные</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <CardContent className="grid gap-4 py-5 sm:grid-cols-2">
              {[
                ['ФИО руководителя', directorName],
                ['Краткое наименование', data.short_name],
                ['Организационно-правовая форма', entityTypeDisplayLabel(data.entity_type) || data.entity_type],
                ['Страна', countryDisplayLabel(data.country) || data.country],
                ['ИИН', data.iin],
                ['Эл. почта', data.contact_email],
                ['Телефон', data.contact_phone],
                ['Юридический адрес', data.legal_address],
                ['Расчётный счёт', data.bank_account],
                ['Банк', data.bank_name],
                ['SWIFT', data.swift],
                ['Номер поставщика', data.vendor_number],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <p className="text-xs font-medium text-slate-500">{label}</p>
                  <p className="text-sm text-slate-900">{value ?? '—'}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sources">
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Категория</TableHead>
                  <TableHead>Роль</TableHead>
                  <TableHead>Документ</TableHead>
                  <TableHead>Дата фиксации</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.sources.length ? (
                  data.sources.map((s) => (
                    <TableRow
                      key={s.id}
                      className={cn(s.document_id && 'cursor-pointer hover:bg-slate-50', preview?.documentId === s.document_id && 'bg-blue-50/60')}
                      onClick={() => {
                        if (!s.document_id) return
                        bindDocumentRow({
                          documentId: s.document_id,
                          filename: `source-${s.document_id.slice(0, 8)}`,
                          category: s.source_category,
                        }).onClick()
                      }}
                      onDoubleClick={() => {
                        if (!s.document_id) return
                        bindDocumentRow({
                          documentId: s.document_id,
                          filename: `source-${s.document_id.slice(0, 8)}`,
                          category: s.source_category,
                        }).onDoubleClick()
                      }}
                    >
                      <TableCell><Badge>{formatSourceCategory(s.source_category)}</Badge></TableCell>
                      <TableCell>{formatCounterpartyRole(s.source_role)}</TableCell>
                      <TableCell className="font-mono text-xs text-blue-700">
                        {s.document_id ? `${s.document_id.slice(0, 8)}…` : '—'}
                      </TableCell>
                      <TableCell>{formatDate(s.observed_at)}</TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableEmpty colSpan={4} message="Источники не зафиксированы" />
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="contracts">
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Номер договора</TableHead>
                  <TableHead>Роль</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.linked_contracts.length ? (
                  data.linked_contracts.map((c) => (
                    <TableRow key={c.contract_id}>
                      <TableCell>{c.contract_number ?? c.contract_id.slice(0, 8)}</TableCell>
                      <TableCell><Badge>{formatCounterpartyRole(c.role)}</Badge></TableCell>
                      <TableCell>
                        <Link to={`/contracts/${c.contract_id}`} className="text-xs text-blue-600 hover:underline">
                          Открыть
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableEmpty colSpan={3} message="Нет связанных договоров" />
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="raw">
          <Card>
            <CardHeader><CardTitle>Данные профиля (JSON)</CardTitle></CardHeader>
            <CardContent>
              <pre className="max-h-96 overflow-auto rounded-md bg-slate-50 p-4 text-xs">
                {JSON.stringify(data.fields_json, null, 2)}
              </pre>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ConfirmDangerDialog
        open={deleteOpen}
        title="Удалить контрагента?"
        description="Контрагент будет удалён из реестра."
        confirmLabel="Удалить"
        loading={remove.isPending}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => remove.mutate()}
      />

      <SlideOver
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Редактирование контрагента"
        description="Обновите реквизиты контрагента в реестре"
        width="md"
      >
        <CreateCounterpartyForm
          counterpartyId={data.id}
          initialValues={counterpartyDetailToForm(data)}
          onClose={() => setEditOpen(false)}
          onSuccess={() => {
            setEditOpen(false)
            queryClient.invalidateQueries({ queryKey: ['counterparty', id] })
          }}
        />
      </SlideOver>
    </div>
  )
}
