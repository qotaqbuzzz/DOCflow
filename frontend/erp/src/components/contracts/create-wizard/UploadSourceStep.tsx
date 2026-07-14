import { useCallback, useRef, useState } from 'react'
import { useTenant } from '@/context/TenantContext'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import { AlertCircle, ArrowRight, FileText, Upload, X } from 'lucide-react'
import { cn } from '@/lib/utils'

const SUPPORTED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.tiff', '.tif', '.webp', '.doc', '.docx', '.xls', '.xlsx']

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface UploadSourceStepProps {
  docType?: string | null
  initialFile?: File | null
  onContinue: (file: File) => void
}

export function UploadSourceStep({ docType, initialFile, onContinue }: UploadSourceStepProps) {
  const { tenantId, tenant } = useTenant()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(initialFile ?? null)
  const [dragOver, setDragOver] = useState(false)

  const addFile = useCallback((files: FileList | File[]) => {
    const file = Array.from(files)[0]
    if (file) setSelectedFile(file)
  }, [])

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      if (e.dataTransfer.files.length) addFile(e.dataTransfer.files)
    },
    [addFile],
  )

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Загрузка договора</h2>
        <p className="mt-1 text-sm text-slate-600">
          Загрузите файл от контрагента — на следующем шаге проверите выбор и запустите обработку.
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

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        accept={SUPPORTED_EXTENSIONS.join(',')}
        disabled={!tenantId}
        onChange={(e) => e.target.files && addFile(e.target.files)}
      />

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          'flex min-h-[240px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 transition-colors',
          dragOver ? 'border-blue-400 bg-blue-50' : 'border-slate-300 bg-slate-50/50 hover:border-slate-400',
          !tenantId && 'cursor-not-allowed opacity-50',
        )}
        onClick={() => tenantId && fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && tenantId && fileInputRef.current?.click()}
      >
        <Upload className="mb-3 h-10 w-10 text-slate-400" />
        <p className="mb-1 text-sm font-medium text-slate-700">Перетащите файл сюда</p>
        <p className="mb-4 text-xs text-slate-500">{SUPPORTED_EXTENSIONS.join(', ')}</p>
        <Button
          type="button"
          variant="primary"
          disabled={!tenantId}
          onClick={(e) => {
            e.stopPropagation()
            fileInputRef.current?.click()
          }}
        >
          <Upload className="h-4 w-4" /> Выбрать файл
        </Button>
      </div>

      {selectedFile && (
        <div className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate text-sm font-medium text-slate-800">{selectedFile.name}</span>
            <span className="shrink-0 text-xs text-slate-500">{formatFileSize(selectedFile.size)}</span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedFile(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label={`Удалить ${selectedFile.name}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <Button
        variant="primary"
        onClick={() => selectedFile && onContinue(selectedFile)}
        disabled={!tenantId || !selectedFile}
      >
        Далее <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  )
}
