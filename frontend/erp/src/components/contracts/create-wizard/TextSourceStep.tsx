import { useState } from 'react'
import { useTenant } from '@/context/TenantContext'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import { AlertCircle, ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'

const DEMO_TEXT = `Договор поставки № SPLY-2026-0001
Поставщик: ТОО Demo Supplier
Покупатель: ТОО Demo Buyer
Сумма договора: 5 000 000 KZT`

export interface TextSourceDraft {
  filename: string
  content: string
}

interface TextSourceStepProps {
  docType?: string | null
  initialDraft?: TextSourceDraft | null
  onContinue: (draft: TextSourceDraft) => void
}

export function TextSourceStep({ docType, initialDraft, onContinue }: TextSourceStepProps) {
  const { tenantId, tenant } = useTenant()
  const [textFilename, setTextFilename] = useState(initialDraft?.filename ?? 'contract.txt')
  const [textContent, setTextContent] = useState(initialDraft?.content ?? '')

  const canContinue = Boolean(tenantId && textFilename.trim() && textContent.trim())

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Вставка текста</h2>
        <p className="mt-1 text-sm text-slate-600">
          Вставьте текст договора — на следующем шаге проверите выбор и запустите обработку.
        </p>
      </div>

      {!tenantId && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle className="h-5 w-5 shrink-0" />
          Выберите организацию в верхней панели.
        </div>
      )}

      {tenant && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>Организация</span>
          <Badge>{tenant.name}</Badge>
          {docType && (
            <>
              <span className="text-slate-400">·</span>
              <Badge>{contractDocTypeLabel(docType)}</Badge>
            </>
          )}
        </div>
      )}

      <Input
        label="Имя файла"
        value={textFilename}
        onChange={(e) => setTextFilename(e.target.value)}
        placeholder="contract.txt"
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="wizard-document-text" className="text-xs font-medium text-slate-600">
          Текст документа
        </label>
        <textarea
          id="wizard-document-text"
          rows={14}
          value={textContent}
          onChange={(e) => setTextContent(e.target.value)}
          placeholder="Вставьте текст договора…"
          className={cn(
            'w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-sm',
            'placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          )}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => onContinue({ filename: textFilename.trim(), content: textContent.trim() })}
          disabled={!canContinue}
        >
          Далее <ArrowRight className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setTextFilename('supply_contract.txt')
            setTextContent(DEMO_TEXT)
          }}
        >
          Демо-текст
        </Button>
      </div>
    </div>
  )
}
