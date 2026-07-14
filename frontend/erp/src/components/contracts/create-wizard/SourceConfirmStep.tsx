import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { useTenant } from '@/context/TenantContext'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import { FileText } from 'lucide-react'
import { cn } from '@/lib/utils'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface SourceConfirmStepProps {
  mode: 'upload' | 'text'
  docType: string
  pendingFile?: File | null
  pendingText?: { filename: string; content: string } | null
}

export function SourceConfirmStep({
  mode,
  docType,
  pendingFile,
  pendingText,
}: SourceConfirmStepProps) {
  const { tenant } = useTenant()

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Проверьте выбор</h2>
        <p className="mt-1 text-sm text-slate-600">
          Убедитесь, что организация, тип договора и источник выбраны верно — затем начнётся обработка.
        </p>
      </div>

      <Card className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Организация</p>
            <p className="mt-1 font-medium text-slate-900">{tenant?.name ?? '—'}</p>
            {tenant?.bin && <p className="text-xs text-slate-500">{tenant.bin}</p>}
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Тип договора</p>
            <p className="mt-1 font-medium text-slate-900">{contractDocTypeLabel(docType)}</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Источник</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge className="bg-slate-100 text-slate-800">
              {mode === 'upload' ? 'Загрузка файла' : 'Вставка текста'}
            </Badge>
            {mode === 'upload' && pendingFile && (
              <>
                <FileText className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-medium text-slate-900">{pendingFile.name}</span>
                <span className="text-xs text-slate-500">{formatFileSize(pendingFile.size)}</span>
              </>
            )}
            {mode === 'text' && pendingText && (
              <span className="text-sm font-medium text-slate-900">{pendingText.filename}</span>
            )}
          </div>
        </div>

        {mode === 'text' && pendingText && (
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Фрагмент текста</p>
            <pre
              className={cn(
                'mt-2 max-h-48 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3',
                'whitespace-pre-wrap font-mono text-xs text-slate-700',
              )}
            >
              {pendingText.content.slice(0, 600)}
              {pendingText.content.length > 600 ? '\n…' : ''}
            </pre>
          </div>
        )}
      </Card>
    </div>
  )
}
