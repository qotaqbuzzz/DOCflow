import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { buildCreateContractUrl } from '@/lib/navigation'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import type { ContractDetail } from '@/lib/types'
import { buildContractDraftEditUrl, canEditContractDraft } from '@/lib/executor'
import { useUser } from '@/context/UserContext'
import { formatNumber, statusLabel } from '@/lib/utils'
import { ExternalLink, FilePen, FileText, Pencil } from 'lucide-react'

interface ContractOverviewTabProps {
  data: ContractDetail
}

export function ContractOverviewTab({ data }: ContractOverviewTabProps) {
  const { currentUser } = useUser()
  const docType = data.contract_subtype ? `${data.contract_subtype}_contract` : null
  const typeLabel = docType ? contractDocTypeLabel(docType) : data.contract_subtype

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {typeLabel && <p className="text-sm text-slate-600">{typeLabel}</p>}
          {data.operation_type && (
            <p className="mt-1 text-xs text-slate-500">Операция: {data.operation_type}</p>
          )}
        </div>
        {data.status && <Badge status={data.status}>{statusLabel(data.status)}</Badge>}
      </div>

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Продавец</dt>
          <dd className="mt-1 text-sm text-slate-900">{data.seller ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Покупатель</dt>
          <dd className="mt-1 text-sm text-slate-900">{data.buyer ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Дата</dt>
          <dd className="mt-1 text-sm text-slate-900">
            {data.contract_date ? String(data.contract_date).slice(0, 10) : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Сумма</dt>
          <dd className="mt-1 text-sm text-slate-900">
            {data.total_amount != null
              ? `${formatNumber(Number(data.total_amount))} ${data.currency ?? ''}`
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Действует с</dt>
          <dd className="mt-1 text-sm text-slate-900">
            {data.valid_from ? String(data.valid_from).slice(0, 10) : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Действует до</dt>
          <dd className="mt-1 text-sm text-slate-900">
            {data.valid_until ? String(data.valid_until).slice(0, 10) : '—'}
          </dd>
        </div>
        {data.incoterms && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Инкотермс</dt>
            <dd className="mt-1 text-sm text-slate-900">{data.incoterms}</dd>
          </div>
        )}
        {data.payment_method && (
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Оплата</dt>
            <dd className="mt-1 text-sm text-slate-900">{data.payment_method}</dd>
          </div>
        )}
      </dl>

      {data.completeness && (
        <div className="mt-6 rounded-lg border border-slate-100 bg-slate-50/80 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Полнота данных</p>
          <p className="mt-1 text-sm text-slate-800">
            Обязательные: {data.completeness.required_present} / {data.completeness.required_total}
            {' · '}
            Рекомендуемые: {data.completeness.recommended_present} / {data.completeness.recommended_total}
            {data.completeness.missing_required?.length
              ? ` · не хватает обязательных: ${data.completeness.missing_required.length}`
              : ''}
          </p>
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        {canEditContractDraft(data.status, currentUser?.role, data.document_id) ? (
          <Link to={buildContractDraftEditUrl(data.document_id)!}>
            <Button variant="primary">
              <Pencil className="h-4 w-4" />
              Редактировать черновик
            </Button>
          </Link>
        ) : data.document_id ? (
          <Link to={`/documents/${data.document_id}`}>
            <Button variant="primary">
              <ExternalLink className="h-4 w-4" />
              Открыть документ
            </Button>
          </Link>
        ) : null}
        {canEditContractDraft(data.status, currentUser?.role, data.document_id) && data.document_id ? (
          <Link to={`/documents/${data.document_id}`}>
            <Button variant="outline">
              <FilePen className="h-4 w-4" />
              Просмотр документа
            </Button>
          </Link>
        ) : null}
        {!data.document_id ? (
          <>
            <p className="w-full text-sm text-amber-800">
              К договору не привязан файл. Загрузите или создайте документ.
            </p>
            <Link to={buildCreateContractUrl({ step: 'method', mode: 'upload' })}>
              <Button variant="outline">
                <FileText className="h-4 w-4" />
                Загрузить
              </Button>
            </Link>
            <Link to={buildCreateContractUrl({ step: 'method' })}>
              <Button variant="outline">Создать из шаблона</Button>
            </Link>
          </>
        ) : null}
      </div>
    </Card>
  )
}
