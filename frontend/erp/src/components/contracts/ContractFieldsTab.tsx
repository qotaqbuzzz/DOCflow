import { Card } from '@/components/ui/Card'
import type { ContractDetail } from '@/lib/types'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { buildContractDraftEditUrl, canEditContractDraft } from '@/lib/executor'
import { useUser } from '@/context/UserContext'
import { Pencil } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

function ReadOnlySection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 px-4 py-2.5 text-sm font-medium text-slate-800">{title}</div>
      <div className="p-4">{children}</div>
    </Card>
  )
}

function FieldGrid({ data }: { data: Record<string, unknown> | null }) {
  if (!data || !Object.keys(data).length) {
    return <p className="text-sm text-slate-400">Нет данных</p>
  }
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {Object.entries(data).map(([key, value]) => (
        <div key={key}>
          <dt className="text-xs font-medium text-slate-500">{key}</dt>
          <dd className="mt-0.5 text-sm text-slate-900">
            {value == null || value === '' ? '—' : String(value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function RecordTable({
  rows,
  columns,
}: {
  rows: Array<Record<string, unknown>>
  columns: Array<{ key: string; label: string }>
}) {
  if (!rows.length) {
    return <p className="text-sm text-slate-400">Нет записей</p>
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((col) => (
            <TableHead key={col.key}>{col.label}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, i) => (
          <TableRow key={i}>
            {columns.map((col) => (
              <TableCell key={col.key}>
                {row[col.key] == null || row[col.key] === '' ? '—' : String(row[col.key])}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

interface ContractFieldsTabProps {
  data: ContractDetail
}

export function ContractFieldsTab({ data }: ContractFieldsTabProps) {
  const { currentUser } = useUser()
  const partyColumns = [
    { key: 'role', label: 'Роль' },
    { key: 'legal_name', label: 'Наименование' },
    { key: 'bin', label: 'БИН' },
  ]
  const lineColumns = [
    { key: 'line_no', label: '№' },
    { key: 'description', label: 'Описание' },
    { key: 'quantity', label: 'Кол-во' },
    { key: 'unit_price', label: 'Цена' },
    { key: 'amount', label: 'Сумма' },
  ]

  const draftEditUrl = buildContractDraftEditUrl(data.document_id)
  const showDraftEdit = canEditContractDraft(data.status, currentUser?.role, data.document_id)

  return (
    <div className="space-y-4">
      {showDraftEdit && draftEditUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-sm text-amber-900">Черновик — поля и текст договора можно изменить в редакторе.</p>
          <Link to={draftEditUrl}>
            <Button variant="primary" size="sm"><Pencil className="h-4 w-4" /> Редактировать черновик</Button>
          </Link>
        </div>
      )}
      <ReadOnlySection title="Административные">
        <FieldGrid data={data.admin} />
      </ReadOnlySection>
      <ReadOnlySection title="Финансовые">
        <FieldGrid data={data.financial} />
      </ReadOnlySection>
      <ReadOnlySection title="Стороны">
        <RecordTable rows={data.parties ?? []} columns={partyColumns} />
      </ReadOnlySection>
      <ReadOnlySection title="Позиции">
        <RecordTable rows={data.lines ?? []} columns={lineColumns} />
      </ReadOnlySection>
      {(data.deadlines?.length ?? 0) > 0 && (
        <ReadOnlySection title="Сроки">
          <RecordTable
            rows={data.deadlines}
            columns={[
              { key: 'kind', label: 'Тип' },
              { key: 'date', label: 'Дата' },
              { key: 'description', label: 'Описание' },
            ]}
          />
        </ReadOnlySection>
      )}
      {(data.payment_terms?.length ?? 0) > 0 && (
        <ReadOnlySection title="Условия оплаты">
          <RecordTable
            rows={data.payment_terms}
            columns={[
              { key: 'term', label: 'Условие' },
              { key: 'days', label: 'Дней' },
              { key: 'percent', label: '%' },
            ]}
          />
        </ReadOnlySection>
      )}
      {data.legal_compliance && Object.keys(data.legal_compliance).length > 0 && (
        <ReadOnlySection title="Юридическое соответствие">
          <FieldGrid data={data.legal_compliance} />
        </ReadOnlySection>
      )}
      {data.lifecycle && Object.keys(data.lifecycle).length > 0 && (
        <ReadOnlySection title="Жизненный цикл">
          <FieldGrid data={data.lifecycle} />
        </ReadOnlySection>
      )}
      {!data.admin && !data.financial && !(data.parties?.length) && !(data.lines?.length) && (
        <Card className="p-6">
          <Table>
            <TableBody>
              <TableEmpty colSpan={1} message="Поля договора пока не заполнены" />
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  )
}
