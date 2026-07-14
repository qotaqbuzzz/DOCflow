import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, REOPENABLE_DOCUMENT_STATUSES } from '@/lib/api'
import { SlideOver } from '@/components/ui/SlideOver'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { Loader2, Upload } from 'lucide-react'

const SUPPORTED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.tiff', '.tif', '.webp', '.doc', '.docx', '.xls', '.xlsx']

interface ReplaceDocumentFileModalProps {
  open: boolean
  onClose: () => void
  documentId: string
  documentStatus: string
  onSuccess: (options: { runAutofill: boolean }) => void
}

export function ReplaceDocumentFileModal({
  open,
  onClose,
  documentId,
  documentStatus,
  onSuccess,
}: ReplaceDocumentFileModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [runAutofill, setRunAutofill] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const needsConfirm = REOPENABLE_DOCUMENT_STATUSES.has(documentStatus)

  const replaceMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error('Выберите файл')
      if (needsConfirm) {
        const ok = window.confirm(
          'Замена файла может изменить извлечённые поля. После загрузки потребуется повторное автозаполнение. Продолжить?',
        )
        if (!ok) throw new Error('Отменено')
      }
      await api.replaceDocumentFile(documentId, selectedFile)
      await api.waitForDocumentReady(documentId)
    },
    onSuccess: () => {
      setError(null)
      setSelectedFile(null)
      onSuccess({ runAutofill })
      onClose()
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'Отменено') return
      setError(err instanceof Error ? err.message : 'Не удалось заменить файл')
    },
  })

  const handleClose = () => {
    if (replaceMutation.isPending) return
    setError(null)
    setSelectedFile(null)
    onClose()
  }

  const addFile = (file: File) => {
    setSelectedFile(file)
    setError(null)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) addFile(file)
  }

  return (
    <SlideOver
      open={open}
      onClose={handleClose}
      title="Заменить файл"
      description="Новый файл заменит текущий документ. OCR и извлечение полей запустятся заново."
      footer={(
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" onClick={handleClose} disabled={replaceMutation.isPending}>
            Отмена
          </Button>
          <Button
            variant="primary"
            onClick={() => replaceMutation.mutate()}
            loading={replaceMutation.isPending}
            disabled={!selectedFile || replaceMutation.isPending}
          >
            Заменить файл
          </Button>
        </div>
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        accept={SUPPORTED_EXTENSIONS.join(',')}
        disabled={replaceMutation.isPending}
        onChange={(e) => e.target.files?.[0] && addFile(e.target.files[0])}
      />

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          'flex min-h-[220px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 transition-colors duration-200',
          dragOver ? 'border-blue-400 bg-blue-50' : 'border-slate-300 bg-slate-50/50 hover:border-slate-400',
          replaceMutation.isPending && 'pointer-events-none opacity-60',
        )}
        onClick={() => !replaceMutation.isPending && fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && fileInputRef.current?.click()}
      >
        {replaceMutation.isPending ? (
          <>
            <Loader2 className="mb-3 h-10 w-10 animate-spin text-blue-500" />
            <p className="text-sm text-slate-600">Загрузка и распознавание файла…</p>
          </>
        ) : (
          <>
            <Upload className="mb-3 h-10 w-10 text-slate-400" />
            <p className="mb-1 text-sm font-medium text-slate-700">Перетащите файл сюда</p>
            <p className="mb-4 text-xs text-slate-500">{SUPPORTED_EXTENSIONS.join(', ')}</p>
            <Button
              type="button"
              variant="primary"
              onClick={(e) => {
                e.stopPropagation()
                fileInputRef.current?.click()
              }}
            >
              <Upload className="h-4 w-4" />
              Выбрать файл
            </Button>
          </>
        )}
      </div>

      {selectedFile && !replaceMutation.isPending && (
        <p className="mt-3 text-sm text-slate-700">
          Выбран: <span className="font-medium">{selectedFile.name}</span>
        </p>
      )}

      <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={runAutofill}
          onChange={(e) => setRunAutofill(e.target.checked)}
          disabled={replaceMutation.isPending}
        />
        <span>Запустить автозаполнение полей после замены</span>
      </label>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </SlideOver>
  )
}
