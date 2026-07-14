import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, DOCUMENT_PROCESSING_STATUSES } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { useDocumentPreview } from '@/context/DocumentPreviewContext'
import { DocumentFieldsPanel, type DocumentFieldsActions } from '@/components/documents/DocumentFieldsPanel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs'
import { cn } from '@/lib/utils'
import { documentCategories } from '@/lib/navigation'
import type { DocumentUploadResponse } from '@/lib/types'
import {
  Upload,
  FileText,
  X,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  FileOutput,
} from 'lucide-react'
import { TaskWizard } from '@/components/documents/TaskWizard'

const SUPPORTED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.tiff', '.tif', '.webp', '.doc', '.docx', '.xls', '.xlsx']

const DEMO_TEXT = `Электронная счёт-фактура ЭСФ № SF-001
Дата: 17.06.2026
Поставщик БИН: 600101000123
Покупатель БИН: 123456789012
Сумма: 1 250 000 KZT`

const DEMO_BY_CATEGORY: Record<string, { filename: string; text: string }> = {
  accounting: { filename: 'esf_demo.txt', text: DEMO_TEXT },
  hr: {
    filename: 'employment_contract.txt',
    text: `Трудовой договор
Работодатель БИН: 123456789012
Работник: Иванов Иван Иванович
ИИН: 900101300123
Должность: Бухгалтер
Дата начала: 01.07.2026`,
  },
  legal: {
    filename: 'supply_contract.txt',
    text: `Договор поставки № SPLY-2026-0001
Поставщик: ТОО Demo Supplier
Покупатель: ТОО Demo Buyer
Сумма договора: 5 000 000 KZT`,
  },
  bank: {
    filename: 'payment_order.txt',
    text: `Платёжное поручение № PP-42
Дата: 17.06.2026
Сумма: 500 000 KZT
БИН получателя: 600101000123
Назначение: Оплата по договору`,
  },
}

function categoryLabel(category?: string): string | undefined {
  if (!category) return undefined
  return documentCategories.find((c) => c.id === category)?.label ?? category
}

interface UploadResult {
  filename: string
  response?: DocumentUploadResponse
  error?: string
}

interface CreateDocumentFormProps {
  variant?: 'page' | 'panel'
  defaultCategory?: string
  defaultTab?: 'upload' | 'text' | 'generate'
  defaultTask?: string
  defaultDocType?: string
  defaultTemplateId?: string
  allowedTabs?: Array<'upload' | 'text' | 'generate'>
  pageMode?: 'upload' | 'text' | 'template'
  onSuccess?: (response: DocumentUploadResponse) => void
  onOcrSuccess?: (response: DocumentUploadResponse) => void
  onClose?: () => void
  layoutMode?: 'default' | 'document-page'
  renderDocumentPage?: (panels: { left: ReactNode; right: ReactNode }) => ReactNode
  externalToolbar?: boolean
  onActionsChange?: (actions: DocumentFieldsActions | null) => void
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function CreateDocumentForm({
  variant = 'page',
  defaultCategory,
  defaultTab = 'upload',
  defaultTask,
  defaultDocType,
  defaultTemplateId,
  allowedTabs = ['upload', 'text', 'generate'],
  pageMode = 'upload',
  onSuccess,
  onOcrSuccess,
  onClose,
  layoutMode = 'default',
  renderDocumentPage,
  externalToolbar,
  onActionsChange,
}: CreateDocumentFormProps) {
  const { tenantId, tenant } = useTenant()
  const { openPreview } = useDocumentPreview()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const uploadIntentRef = useRef<'open' | 'ocr'>('open')

  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [textFilename, setTextFilename] = useState('document.txt')
  const [textContent, setTextContent] = useState('')
  const [uploadResults, setUploadResults] = useState<UploadResult[]>([])
  const [activeTab, setActiveTab] = useState(defaultTab)
  const [lastSuccess, setLastSuccess] = useState<DocumentUploadResponse | null>(null)
  const [approvedId, setApprovedId] = useState<string | null>(null)

  useEffect(() => {
    if (!allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0] ?? defaultTab)
    }
  }, [allowedTabs, activeTab, defaultTab])

  const invalidateQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['documents'] })
    queryClient.invalidateQueries({ queryKey: ['summary'] })
    queryClient.invalidateQueries({ queryKey: ['review-queue'] })
    queryClient.invalidateQueries({ queryKey: ['review-queue-count'] })
    queryClient.invalidateQueries({ queryKey: ['contracts'] })
  }

  const handleSuccess = (response: DocumentUploadResponse) => {
    setLastSuccess(response)
    setApprovedId(null)
    invalidateQueries()
    const skipSidebar = layoutMode === 'document-page' || !!onSuccess || !!onOcrSuccess
    if (!skipSidebar && (['draft', 'needs_review'].includes(response.status) || DOCUMENT_PROCESSING_STATUSES.has(response.status))) {
      openPreview({
        documentId: response.id,
        filename: response.filename,
        status: response.status,
      })
    }
    if (uploadIntentRef.current === 'ocr') {
      onOcrSuccess?.(response)
    } else {
      onSuccess?.(response)
    }
    uploadIntentRef.current = 'open'
  }

  const addFiles = useCallback((files: FileList | File[]) => {
    const incoming = Array.from(files)
    setSelectedFiles((prev) => {
      const names = new Set(prev.map((f) => f.name))
      const merged = [...prev]
      for (const file of incoming) {
        if (!names.has(file.name)) merged.push(file)
      }
      return merged
    })
    setUploadResults([])
    setLastSuccess(null)
  }, [])

  const removeFile = (name: string) => {
    setSelectedFiles((prev) => prev.filter((f) => f.name !== name))
  }

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (!tenantId) throw new ApiError('Выберите организацию', 400)
      const results: UploadResult[] = []
      for (const file of files) {
        try {
          const response = await api.uploadDocument(tenantId, file, defaultCategory)
          queryClient.invalidateQueries({ queryKey: ['document-extraction', response.id] })
          queryClient.invalidateQueries({ queryKey: ['document', response.id] })
          results.push({ filename: file.name, response })
        } catch (err) {
          results.push({
            filename: file.name,
            error: err instanceof Error ? err.message : 'Upload failed',
          })
        }
      }
      return results
    },
    onSuccess: (results) => {
      setUploadResults(results)
      setSelectedFiles([])
      const ok = results.filter((r) => r.response)
      if (ok.length === 1 && ok[0].response) handleSuccess(ok[0].response)
      else invalidateQueries()
    },
  })

  const textMutation = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new ApiError('Выберите организацию', 400)
      if (!textFilename.trim()) throw new ApiError('Filename is required', 400)
      if (!textContent.trim()) throw new ApiError('Document text is required', 400)
      return api.ingestTextDocument(tenantId, textFilename.trim(), textContent.trim(), defaultCategory)
    },
    onSuccess: (response) => {
      setTextContent('')
      handleSuccess(response)
    },
  })

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
    },
    [addFiles],
  )

  const successCount = uploadResults.filter((r) => r.response).length
  const errorCount = uploadResults.filter((r) => r.error).length
  const isPanel = variant === 'panel'

  const resetForm = () => {
    setLastSuccess(null)
    setUploadResults([])
    setSelectedFiles([])
  }

  const pageTitle = pageMode === 'template'
    ? 'Создать документ'
    : pageMode === 'text'
      ? 'Вставить текст'
      : 'Загрузить документ'
  const categoryNote = defaultCategory
    ? ` Только документы категории ${categoryLabel(defaultCategory) ?? defaultCategory}.`
    : ''
  const pageDescription = (pageMode === 'template'
    ? 'Выберите тип документа, заполните поля анкеты и создайте файл для проверки.'
    : pageMode === 'text'
      ? 'Вставьте текст документа, если нет файла для загрузки.'
      : 'Загрузите файл. Извлечённые поля появятся ниже для проверки и утверждения.') + categoryNote


  const formTabsProps = {
    activeTab,
    onTabChange: setActiveTab,
    defaultTab,
    allowedTabs,
    defaultCategory,
    defaultTask,
    defaultDocType,
    defaultTemplateId,
    fileInputRef,
    tenantId,
    selectedFiles,
    dragOver,
    setDragOver,
    onDrop,
    addFiles,
    removeFile,
    clearFiles: () => setSelectedFiles([]),
    uploadMutation,
    textFilename,
    setTextFilename,
    textContent,
    setTextContent,
    textMutation,
    onGenerateSuccess: handleSuccess,
    previewInSidebar: layoutMode !== 'document-page',
    layoutMode,
    onUploadClick: () => {
      uploadIntentRef.current = 'open'
      uploadMutation.mutate(selectedFiles)
    },
    onOcrUpload: layoutMode === 'document-page' && onOcrSuccess
      ? () => {
          uploadIntentRef.current = 'ocr'
          uploadMutation.mutate(selectedFiles)
        }
      : undefined,
    externalToolbar,
    onActionsChange,
  }

  const tenantBanner = (
    <>
      {!tenantId && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle className="h-5 w-5 shrink-0" />
          Выберите организацию в верхней панели.
        </div>
      )}
      {tenant && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>Организация</span>
          <Badge>{tenant.name}</Badge>
          <span className="font-mono text-xs text-slate-500">{tenant.bin}</span>
          {defaultCategory && (
            <>
              <span className="text-slate-400">·</span>
              <Badge>{categoryLabel(defaultCategory)}</Badge>
            </>
          )}
        </div>
      )}
    </>
  )

  if (renderDocumentPage) {
    return renderDocumentPage({
      left: <FormTabs {...formTabsProps} splitSide="left" />,
      right: (
        <div className="flex h-full min-h-0 flex-col gap-2">
          {tenantBanner}
          <p className="shrink-0 text-xs text-slate-500">{pageDescription}</p>
          <div className="min-h-0 flex-1 overflow-hidden">
            <FormTabs {...formTabsProps} splitSide="right" embedded />
          </div>
          {uploadResults.length > 0 && (
            <div className="space-y-2">
              {uploadResults.map((result) => (
                <div
                  key={result.filename}
                  className={cn(
                    'flex items-center justify-between rounded-md border px-3 py-2 text-sm',
                    result.response ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50',
                  )}
                >
                  <span className="truncate font-medium">{result.filename}</span>
                  <span className="text-xs">{result.response ? 'OK' : result.error}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ),
    })
  }

  if (layoutMode === 'document-page' && !isPanel) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2">
        {tenantBanner}
        <p className="shrink-0 text-xs text-slate-500">{pageDescription}</p>
        <div className="min-h-0 flex-1 overflow-hidden">
          <FormTabs {...formTabsProps} splitSide="right" embedded />
        </div>
      </div>
    )
  }

  return (
    <div className={cn('space-y-4', !isPanel && (defaultCategory === 'legal' ? 'mx-auto max-w-6xl space-y-6' : 'mx-auto max-w-4xl space-y-6'))}>
      {!tenantId && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle className="h-5 w-5 shrink-0" />
          Выберите организацию в верхней панели.
        </div>
      )}

      {tenant && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>Организация</span>
          <Badge>{tenant.name}</Badge>
          <span className="font-mono text-xs text-slate-500">{tenant.bin}</span>
          {defaultCategory && (
            <>
              <span className="text-slate-400">·</span>
              <Badge>{categoryLabel(defaultCategory)} only</Badge>
            </>
          )}
        </div>
      )}

      {!isPanel && allowedTabs.length === 1 && allowedTabs[0] === 'upload' && !lastSuccess ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{pageDescription}</p>
          <FormTabs
              activeTab={activeTab}
              onTabChange={setActiveTab}
              defaultTab={defaultTab}
              allowedTabs={allowedTabs}
              defaultCategory={defaultCategory}
              defaultTask={defaultTask}
              defaultDocType={defaultDocType}
              defaultTemplateId={defaultTemplateId}
              fileInputRef={fileInputRef}
              tenantId={tenantId}
              selectedFiles={selectedFiles}
              dragOver={dragOver}
              setDragOver={setDragOver}
              onDrop={onDrop}
              addFiles={addFiles}
              removeFile={removeFile}
              clearFiles={() => setSelectedFiles([])}
              uploadMutation={uploadMutation}
              textFilename={textFilename}
              setTextFilename={setTextFilename}
              textContent={textContent}
              setTextContent={setTextContent}
              textMutation={textMutation}
              onGenerateSuccess={handleSuccess}
            />
        </div>
      ) : !isPanel ? (
        <Card>
          <CardHeader>
            <CardTitle>{pageTitle}</CardTitle>
            <p className="text-xs text-slate-500">
              {pageDescription}
            </p>
          </CardHeader>
          <CardContent>
            <FormTabs
              activeTab={activeTab}
              onTabChange={setActiveTab}
              defaultTab={defaultTab}
              allowedTabs={allowedTabs}
              defaultCategory={defaultCategory}
              defaultTask={defaultTask}
              defaultDocType={defaultDocType}
              defaultTemplateId={defaultTemplateId}
              fileInputRef={fileInputRef}
              tenantId={tenantId}
              selectedFiles={selectedFiles}
              dragOver={dragOver}
              setDragOver={setDragOver}
              onDrop={onDrop}
              addFiles={addFiles}
              removeFile={removeFile}
              clearFiles={() => setSelectedFiles([])}
              uploadMutation={uploadMutation}
              textFilename={textFilename}
              setTextFilename={setTextFilename}
              textContent={textContent}
              setTextContent={setTextContent}
              textMutation={textMutation}
              onGenerateSuccess={handleSuccess}
            />
          </CardContent>
        </Card>
      ) : null}

      {isPanel && (
        <FormTabs
          activeTab={activeTab}
          onTabChange={setActiveTab}
          defaultTab={defaultTab}
          allowedTabs={allowedTabs}
          defaultCategory={defaultCategory}
          defaultTask={defaultTask}
              defaultDocType={defaultDocType}
              defaultTemplateId={defaultTemplateId}
          fileInputRef={fileInputRef}
          tenantId={tenantId}
          selectedFiles={selectedFiles}
          dragOver={dragOver}
          setDragOver={setDragOver}
          onDrop={onDrop}
          addFiles={addFiles}
          removeFile={removeFile}
          clearFiles={() => setSelectedFiles([])}
          uploadMutation={uploadMutation}
          textFilename={textFilename}
          setTextFilename={setTextFilename}
          textContent={textContent}
          setTextContent={setTextContent}
          textMutation={textMutation}
          onGenerateSuccess={handleSuccess}
        />
      )}

      {uploadResults.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Результаты загрузки</CardTitle>
            <p className="text-xs text-slate-500">
              {successCount} succeeded, {errorCount} failed
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            {uploadResults.map((result) => (
              <div
                key={result.filename}
                className={cn(
                  'flex items-center justify-between rounded-md border px-3 py-2 text-sm',
                  result.response ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {result.response ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <span className="truncate font-medium">{result.filename}</span>
                </div>
                <div className="shrink-0 text-xs">
                  {result.response ? (
                    <Badge status={result.response.status}>{result.response.status}</Badge>
                  ) : (
                    <span className="text-red-700">{result.error}</span>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {lastSuccess && (
        <div className="space-y-4">
          <Card className={approvedId === lastSuccess.id ? 'border-emerald-200 bg-emerald-50/40' : 'border-blue-200 bg-blue-50/30'}>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 py-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600" />
                <div>
                  <p className="font-semibold text-slate-900">
                    {approvedId === lastSuccess.id ? 'Документ утверждён' : 'Документ загружен'}
                  </p>
                  <p className="text-sm text-slate-600">
                    <span className="font-medium">{lastSuccess.filename}</span>
                    {' · '}
                    <Badge status={lastSuccess.status}>{lastSuccess.status.replace(/_/g, ' ')}</Badge>
                  </p>
                  {(['draft', 'needs_review'].includes(lastSuccess.status) || DOCUMENT_PROCESSING_STATUSES.has(lastSuccess.status)) && approvedId !== lastSuccess.id && (
                    <p className="mt-1 text-sm text-slate-600">
                      Review the extracted fields below and click Approve changes.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {isPanel ? (
                  <Button size="sm" variant="outline" onClick={onClose}>
                    Done
                  </Button>
                ) : (
                  <Link to="/contracts">
                    <Button size="sm" variant="outline">К договорам</Button>
                  </Link>
                )}
                <Button size="sm" variant="ghost" onClick={resetForm}>
                  Upload another
                </Button>
              </div>
            </CardContent>
          </Card>

          {(['draft', 'needs_review'].includes(lastSuccess.status) || DOCUMENT_PROCESSING_STATUSES.has(lastSuccess.status)) && approvedId !== lastSuccess.id && (
            <DocumentFieldsPanel
              documentId={lastSuccess.id}
              documentStatus={lastSuccess.status}
              onApproved={() => {
                setApprovedId(lastSuccess.id)
                setLastSuccess((prev) => (prev ? { ...prev, status: 'loaded' } : prev))
                invalidateQueries()
              }}
              onRejected={() => {
                setLastSuccess((prev) => (prev ? { ...prev, status: 'rejected' } : prev))
                invalidateQueries()
              }}
            />
          )}
        </div>
      )}

      {!isPanel && lastSuccess && (
        <Card>
          <CardHeader>
            <CardTitle>What happens next</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-3 sm:grid-cols-4">
              {[
                { step: '1', label: 'Ingest', desc: 'File stored and normalized' },
                { step: '2', label: 'Classify', desc: 'Category detected automatically' },
                { step: '3', label: 'Extract', desc: 'Fields pulled into dataset' },
                { step: '4', label: 'Approve', desc: 'Edit fields and approve changes' },
              ].map((item) => (
                <li key={item.step} className="rounded-md border border-slate-100 bg-slate-50 px-3 py-3">
                  <p className="text-xs font-bold text-blue-700">Step {item.step}</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{item.label}</p>
                  <p className="text-xs text-slate-500">{item.desc}</p>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

interface FormTabsProps {
  activeTab?: 'upload' | 'text' | 'generate'
  onTabChange?: (tab: 'upload' | 'text' | 'generate') => void
  defaultTab?: 'upload' | 'text' | 'generate'
  allowedTabs?: Array<'upload' | 'text' | 'generate'>
  defaultCategory?: string
  defaultTask?: string
  defaultDocType?: string
  defaultTemplateId?: string
  fileInputRef: React.RefObject<HTMLInputElement | null>
  tenantId: string | null
  selectedFiles: File[]
  dragOver: boolean
  setDragOver: (v: boolean) => void
  onDrop: (e: React.DragEvent) => void
  addFiles: (files: FileList | File[]) => void
  removeFile: (name: string) => void
  clearFiles: () => void
  uploadMutation: ReturnType<typeof useMutation<UploadResult[], Error, File[]>>
  textFilename: string
  setTextFilename: (v: string) => void
  textContent: string
  setTextContent: (v: string) => void
  textMutation: ReturnType<typeof useMutation<DocumentUploadResponse, Error, void>>
  onGenerateSuccess?: (response: DocumentUploadResponse) => void
  previewInSidebar?: boolean
  layoutMode?: 'default' | 'document-page'
  splitSide?: 'full' | 'left' | 'right'
  onOcrUpload?: () => void
  onUploadClick?: () => void
  embedded?: boolean
  externalToolbar?: boolean
  onActionsChange?: (actions: DocumentFieldsActions | null) => void
}

function FormTabs({
  activeTab,
  onTabChange,
  defaultTab = 'upload',
  allowedTabs = ['upload', 'text', 'generate'],
  defaultCategory,
  defaultTask,
  defaultDocType,
  defaultTemplateId,
  fileInputRef,
  tenantId,
  selectedFiles,
  dragOver,
  setDragOver,
  onDrop,
  addFiles,
  removeFile,
  clearFiles,
  uploadMutation,
  textFilename,
  setTextFilename,
  textContent,
  setTextContent,
  textMutation,
  onGenerateSuccess,
  previewInSidebar = true,
  layoutMode = 'default',
  splitSide = 'full',
  onOcrUpload,
  onUploadClick,
  embedded,
  externalToolbar,
  onActionsChange,
}: FormTabsProps) {
  const showTabs = allowedTabs.length > 1
  const currentTab = activeTab && allowedTabs.includes(activeTab) ? activeTab : allowedTabs[0]

  const uploadDropzone = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        accept={SUPPORTED_EXTENSIONS.join(',')}
        disabled={!tenantId || uploadMutation.isPending}
        onChange={(e) => e.target.files && addFiles(e.target.files)}
      />
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={cn(
          'flex min-h-[280px] cursor-pointer flex-1 flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 transition-colors duration-200',
          layoutMode === 'document-page' ? 'border-slate-200 bg-slate-50/80 m-3' : '',
          dragOver ? 'border-blue-400 bg-blue-50' : layoutMode !== 'document-page' ? 'border-slate-300 bg-slate-50/50 hover:border-slate-400 hover:bg-white' : 'border-slate-200 hover:border-slate-400',
          !tenantId && 'cursor-not-allowed opacity-50',
        )}
        onClick={() => tenantId && fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && tenantId && fileInputRef.current?.click()}
        aria-label="Select files to upload"
      >
        <Upload className="mb-3 h-10 w-10 text-slate-400" />
        <p className="mb-1 text-sm font-medium text-slate-700">Перетащите файл сюда</p>
        <p className="mb-4 text-xs text-slate-500">{SUPPORTED_EXTENSIONS.join(', ')}</p>
        <Button
          type="button"
          variant="primary"
          disabled={!tenantId || uploadMutation.isPending}
          onClick={(e) => {
            e.stopPropagation()
            fileInputRef.current?.click()
          }}
        >
          <Upload className="h-4 w-4" />
          Выбрать файл
        </Button>
      </div>
    </>
  )

  const uploadActions = (
    <>
      {selectedFiles.length > 0 && (
        <ul className="space-y-2">
          {selectedFiles.map((file) => (
            <li
              key={file.name}
              className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="truncate text-sm font-medium text-slate-800">{file.name}</span>
                <span className="shrink-0 text-xs text-slate-500">{formatFileSize(file.size)}</span>
              </div>
              <button
                type="button"
                onClick={() => removeFile(file.name)}
                className="cursor-pointer rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                aria-label={`Remove ${file.name}`}
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={cn('flex flex-wrap gap-2', layoutMode === 'document-page' && 'flex-col sm:flex-row')}>
        <Button
          variant="primary"
          className={cn(layoutMode === 'document-page' && 'w-full sm:w-auto')}
          onClick={() => (onUploadClick ?? (() => uploadMutation.mutate(selectedFiles)))()}
          loading={uploadMutation.isPending}
          disabled={!tenantId || selectedFiles.length === 0}
        >
          <Upload className="h-4 w-4" />
          Загрузить документ{selectedFiles.length ? ` (${selectedFiles.length})` : ''}
        </Button>
        {layoutMode === 'document-page' && onOcrUpload && (
          <Button
            variant="outline"
            className="w-full sm:w-auto"
            onClick={onOcrUpload}
            loading={uploadMutation.isPending}
            disabled={!tenantId || selectedFiles.length === 0}
          >
            <Sparkles className="h-4 w-4" />
            OCR
          </Button>
        )}
        {selectedFiles.length > 0 && (
          <Button variant="outline" onClick={clearFiles} disabled={uploadMutation.isPending}>
            Очистить
          </Button>
        )}
      </div>
    </>
  )

  const uploadPanel = (
    <>
      {uploadDropzone}
      {uploadActions}
    </>
  )

  const textEditor = (
    <div className={cn('flex flex-col gap-1.5', layoutMode === 'document-page' && 'h-full min-h-[360px] p-3')}>
      <label htmlFor="document-text" className="text-xs font-medium text-slate-600">
        Текст документа
      </label>
      <textarea
        id="document-text"
        rows={layoutMode === 'document-page' ? 20 : 8}
        value={textContent}
        onChange={(e) => setTextContent(e.target.value)}
        placeholder="Вставьте текст договора..."
        className={cn(
          'w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-sm transition-colors duration-200 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          layoutMode === 'document-page' && 'min-h-[320px] flex-1 resize-none',
        )}
      />
    </div>
  )

  const textActions = (
    <div className="space-y-4">
      <Input
        label="Имя файла"
        value={textFilename}
        onChange={(e) => setTextFilename(e.target.value)}
        placeholder="contract.txt"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => textMutation.mutate()}
          loading={textMutation.isPending}
          disabled={!tenantId || !textContent.trim()}
        >
          <Sparkles className="h-4 w-4" />
          Создать и обработать
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            const demo = (defaultCategory ? DEMO_BY_CATEGORY[defaultCategory] : undefined) ?? DEMO_BY_CATEGORY.accounting
            setTextFilename(demo.filename)
            setTextContent(demo.text)
          }}
        >
          Демо-текст
        </Button>
      </div>
      {textMutation.isError && (
        <p className="text-sm text-red-600">
          {textMutation.error instanceof Error ? textMutation.error.message : 'Failed to create document'}
        </p>
      )}
    </div>
  )

  if (splitSide === 'left') {
    if (currentTab === 'upload') {
      return (
        <div className="flex h-full flex-col gap-4 p-3">
          {uploadDropzone}
          {uploadActions}
        </div>
      )
    }
    if (currentTab === 'text') {
      return (
        <div className="flex h-full flex-col gap-4 p-3">
          {textEditor}
          {textActions}
        </div>
      )
    }
    return null
  }

  if (splitSide === 'right') {
    if (currentTab === 'upload') {
      return uploadMutation.isPending ? (
        <p className="text-sm text-slate-500">Идёт загрузка и обработка файла…</p>
      ) : null
    }
    if (currentTab === 'text') return null
    const wizardEmbedded = embedded ?? layoutMode === 'document-page'
    return wizardEmbedded ? (
      <TaskWizard
        defaultCategory={defaultCategory}
        defaultTask={defaultTask}
        defaultDocType={defaultDocType}
        defaultTemplateId={defaultTemplateId}
        onSuccess={onGenerateSuccess}
        onRequestUploadTab={() => onTabChange?.('upload')}
        previewInSidebar={previewInSidebar}
        embedded
        externalToolbar={externalToolbar}
        onActionsChange={onActionsChange}
      />
    ) : (
      <div className="space-y-3">
        <TaskWizard
          defaultCategory={defaultCategory}
          defaultTask={defaultTask}
          defaultDocType={defaultDocType}
          defaultTemplateId={defaultTemplateId}
          onSuccess={onGenerateSuccess}
          onRequestUploadTab={() => onTabChange?.('upload')}
          previewInSidebar={previewInSidebar}
        />
      </div>
    )
  }

  if (!showTabs) {
    if (currentTab === 'upload') return <div>{uploadPanel}</div>
    if (currentTab === 'text') {
      return (
        <div className="space-y-4">
          <Input
            label="Filename"
            value={textFilename}
            onChange={(e) => setTextFilename(e.target.value)}
            placeholder="invoice_demo.txt"
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="document-text" className="text-xs font-medium text-slate-600">
              Document text
            </label>
            <textarea
              id="document-text"
              rows={8}
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              placeholder="Paste OCR text or document content here..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-sm transition-colors duration-200 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => textMutation.mutate()}
              loading={textMutation.isPending}
              disabled={!tenantId || !textContent.trim()}
            >
              <Sparkles className="h-4 w-4" />
              Create & process
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const demo = (defaultCategory ? DEMO_BY_CATEGORY[defaultCategory] : undefined) ?? DEMO_BY_CATEGORY.accounting
                setTextFilename(demo.filename)
                setTextContent(demo.text)
              }}
            >
              Load demo text
            </Button>
          </div>
          {textMutation.isError && (
            <p className="text-sm text-red-600">
              {textMutation.error instanceof Error ? textMutation.error.message : 'Failed to create document'}
            </p>
          )}
        </div>
      )
    }
    return (
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          Fill in the template fields for your document type, then create the file.
        </p>
        <TaskWizard
          defaultCategory={defaultCategory}
          defaultTask={defaultTask}
          defaultDocType={defaultDocType}
          defaultTemplateId={defaultTemplateId}
          onSuccess={onGenerateSuccess}
          onRequestUploadTab={() => onTabChange?.('upload')}
          previewInSidebar={previewInSidebar}
        />
      </div>
    )
  }

  return (
    <Tabs defaultValue={defaultTab} value={currentTab} onValueChange={(v) => onTabChange?.(v as 'upload' | 'text' | 'generate')}>
      <TabsList>
        {allowedTabs.includes('upload') && (
          <TabsTrigger value="upload">
            <Upload className="mr-1.5 inline h-4 w-4" />
            Upload file
          </TabsTrigger>
        )}
        {allowedTabs.includes('text') && (
          <TabsTrigger value="text">
            <FileText className="mr-1.5 inline h-4 w-4" />
            Paste text
          </TabsTrigger>
        )}
        {allowedTabs.includes('generate') && (
          <TabsTrigger value="generate">
            <FileOutput className="mr-1.5 inline h-4 w-4" />
            From template
          </TabsTrigger>
        )}
      </TabsList>

      {allowedTabs.includes('upload') && (
      <TabsContent value="upload">
        {uploadPanel}
      </TabsContent>
      )}

      {allowedTabs.includes('text') && (
      <TabsContent value="text">
        <div className="space-y-4">
          <Input
            label="Filename"
            value={textFilename}
            onChange={(e) => setTextFilename(e.target.value)}
            placeholder="invoice_demo.txt"
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="document-text" className="text-xs font-medium text-slate-600">
              Document text
            </label>
            <textarea
              id="document-text"
              rows={8}
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              placeholder="Paste OCR text or document content here..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-sm transition-colors duration-200 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => textMutation.mutate()}
              loading={textMutation.isPending}
              disabled={!tenantId || !textContent.trim()}
            >
              <Sparkles className="h-4 w-4" />
              Create & process
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const demo = (defaultCategory ? DEMO_BY_CATEGORY[defaultCategory] : undefined) ?? DEMO_BY_CATEGORY.accounting
                setTextFilename(demo.filename)
                setTextContent(demo.text)
              }}
            >
              Load demo text
            </Button>
          </div>
          {textMutation.isError && (
            <p className="text-sm text-red-600">
              {textMutation.error instanceof Error ? textMutation.error.message : 'Failed to create document'}
            </p>
          )}
        </div>
      </TabsContent>
      )}

      {allowedTabs.includes('generate') && (
      <TabsContent value="generate">
        <p className="mb-3 text-sm text-slate-600">
          Fill in the template fields for your document type, then create the file.
        </p>
        <TaskWizard defaultCategory={defaultCategory} defaultTask={defaultTask}
          defaultDocType={defaultDocType}
          defaultTemplateId={defaultTemplateId} onSuccess={onGenerateSuccess} onRequestUploadTab={() => onTabChange?.('upload')} previewInSidebar={previewInSidebar} />
      </TabsContent>
      )}
    </Tabs>
  )
}
