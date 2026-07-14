import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { CONTRACT_TEMPLATE_OPTIONS } from '@/lib/fieldSelectOptions'
import { cn } from '@/lib/utils'
import {
  Briefcase,
  FileSignature,
  Handshake,
  Layers,
  Package,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

const APPROVAL_DOC_TYPES = new Set(['supply_contract', 'service_contract', 'lease_contract'])

interface ContractTypeStepProps {
  selectedDocType?: string | null
  onSelect: (docType: string) => void
  allowedDocTypes?: string[]
}

const TYPE_ICONS: Record<string, LucideIcon> = {
  supply_contract: Package,
  service_contract: Wrench,
  lease_contract: Briefcase,
  framework_agreement: Layers,
  work_contract: Handshake,
  agency_agreement: FileSignature,
}

const TYPE_HINTS: Record<string, string> = {
  supply_contract: 'Поставка товаров и материалов',
  service_contract: 'Оказание услуг контрагенту',
  lease_contract: 'Аренда имущества или оборудования',
  framework_agreement: 'Рамочные условия на серию сделок',
  work_contract: 'Выполнение работ подрядчиком',
  agency_agreement: 'Представительство и посредничество',
}

export function ContractTypeStep({ selectedDocType, onSelect, allowedDocTypes }: ContractTypeStepProps) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Тип договора</h2>
        <p className="mt-1 text-sm text-slate-600">
          Укажите вид договора — от этого зависят шаблоны и поля анкеты.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CONTRACT_TEMPLATE_OPTIONS.filter((o) => !allowedDocTypes?.length || allowedDocTypes.includes(o.value)).map(({ value, label }) => {
          const Icon = TYPE_ICONS[value] ?? FileSignature
          const selected = selectedDocType === value
          return (
            <Card
              key={value}
              className={cn(
                'flex cursor-pointer flex-col p-4 transition-colors hover:border-blue-200 hover:bg-blue-50/30',
                selected && 'border-blue-400 ring-2 ring-blue-100',
              )}
              onClick={() => onSelect(value)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(value)}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50">
                  <Icon className="h-5 w-5 text-blue-600" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-slate-900">{label}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{TYPE_HINTS[value] ?? ''}</p>
                  {APPROVAL_DOC_TYPES.has(value) ? (
                    <Badge className="mt-1 bg-violet-100 text-violet-800">С маршрутом согласования</Badge>
                  ) : (
                    <Badge className="mt-1">Без автосогласования</Badge>
                  )}
                </div>
              </div>
              <Button
                variant={selected ? 'primary' : 'outline'}
                size="sm"
                className="mt-3 w-full"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(value)
                }}
              >
                {selected ? 'Выбрано' : 'Выбрать'}
              </Button>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
