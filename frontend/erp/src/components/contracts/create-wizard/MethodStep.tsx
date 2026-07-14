import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import type { ContractCreateMode } from '@/lib/navigation'
import { FileText, Gavel, Sparkles, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MethodStepProps {
  onSelect: (mode: ContractCreateMode) => void
  selectedMode?: ContractCreateMode | null
}

const METHODS: Array<{
  mode: ContractCreateMode
  icon: typeof Gavel
  title: string
  description: string
}> = [
  {
    mode: 'template',
    icon: Gavel,
    title: 'Из шаблона',
    description: 'Выберите юридический шаблон и заполните карточку договора',
  },
  {
    mode: 'upload',
    icon: Upload,
    title: 'Загрузить входящий',
    description: 'PDF или Word от контрагента — OCR и извлечение полей',
  },
  {
    mode: 'construct',
    icon: Sparkles,
    title: 'Конструктор',
    description: 'Ответьте на вопросы — система соберёт договор с нужными условиями',
  },
  {
    mode: 'text',
    icon: FileText,
    title: 'Вставить текст',
    description: 'Вставьте текст договора для классификации и извлечения',
  },
]

export function MethodStep({ onSelect, selectedMode }: MethodStepProps) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Способ создания</h2>
        <p className="mt-1 text-sm text-slate-600">
          Выберите, как вы хотите подготовить договор.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {METHODS.map(({ mode, icon: Icon, title, description }) => (
          <Card
            key={mode}
            className={cn(
              'flex cursor-pointer flex-col p-5 transition-colors hover:border-blue-200 hover:bg-blue-50/30',
              selectedMode === mode && 'border-blue-400 ring-2 ring-blue-100',
            )}
            onClick={() => onSelect(mode)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && onSelect(mode)}
          >
            <Icon className="h-8 w-8 text-blue-600" />
            <h3 className="mt-3 font-semibold text-slate-900">{title}</h3>
            <p className="mt-1 flex-1 text-sm text-slate-600">{description}</p>
            <Button
              variant={selectedMode === mode ? 'primary' : 'outline'}
              className="mt-4 w-full"
              onClick={(e) => {
                e.stopPropagation()
                onSelect(mode)
              }}
            >
              Выбрать
            </Button>
          </Card>
        ))}
      </div>
    </div>
  )
}
