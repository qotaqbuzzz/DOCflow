import { useCallback, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { DocumentPageLayout } from '@/components/documents/DocumentPageLayout'
import { OnlyOfficeEditor, type OnlyOfficeEditorHandle } from '@/components/legal/OnlyOfficeEditor'
import { WordSaveStatus } from '@/components/legal/WordSaveStatus'
import { TemplatePlaceholderFixPanel } from '@/components/legal/TemplatePlaceholderFixPanel'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { CONTRACT_TEMPLATE_OPTIONS } from '@/lib/fieldSelectOptions'
import { datasetForContractDocType } from '@/lib/contractDatasets'
import { getExecutorName } from '@/lib/executor'
import type { LegalTemplate } from '@/lib/types'
import {
  AlertCircle,
  FilePlus2,
  FileType,
  Sparkles,
  Upload,
} from 'lucide-react'

type WorkspacePhase = 'setup' | 'editor'

interface TemplateWordWorkspaceProps {
  template?: LegalTemplate | null
  forkFrom?: LegalTemplate | null
  onDone: (template: LegalTemplate) => void
  onCancel: () => void
}

export function TemplateWordWorkspace({
  template: initialTemplate,
  forkFrom,
  onDone,
  onCancel,
}: TemplateWordWorkspaceProps) {
  const { tenantId } = useTenant()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isEdit = Boolean(initialTemplate?.id && !initialTemplate.is_builtin)
  const [phase, setPhase] = useState<WorkspacePhase>(isEdit ? 'editor' : 'setup')
  const [activeTemplate, setActiveTemplate] = useState<LegalTemplate | null>(initialTemplate ?? null)

  const [title, setTitle] = useState(initialTemplate?.title ?? forkFrom?.title ?? '')
  const [description, setDescription] = useState(initialTemplate?.description ?? forkFrom?.description ?? '')
  const [docType, setDocType] = useState(
    initialTemplate?.doc_type ?? forkFrom?.doc_type ?? CONTRACT_TEMPLATE_OPTIONS[0]?.value ?? '',
  )

  const resolvedDatasetId = datasetForContractDocType(docType)

  const dataset = useQuery({
    queryKey: ['dataset', resolvedDatasetId],
    queryFn: () => api.getDataset(resolvedDatasetId!),
    enabled: !!resolvedDatasetId,
  })

  const onlyofficeStatus = useQuery({
    queryKey: ['onlyoffice-status'],
    queryFn: () => api.getOnlyOfficeStatus(),
  })

  const [editorRevision, setEditorRevision] = useState(0)
  const [wordModified, setWordModified] = useState(false)
  const [metaSaved, setMetaSaved] = useState(false)
  const [closing, setClosing] = useState(false)
  const editorRef = useRef<OnlyOfficeEditorHandle>(null)

  const onlyofficeConfig = useQuery({
    queryKey: ['onlyoffice-config', activeTemplate?.id, tenantId, editorRevision],
    queryFn: () => api.getLegalTemplateOnlyOfficeConfig(activeTemplate!.id, tenantId!, getExecutorName()),
    enabled:
      phase === 'editor' &&
      !!activeTemplate?.id &&
      !activeTemplate.is_builtin &&
      activeTemplate.template_format === 'docx' &&
      !!tenantId &&
      Boolean(onlyofficeStatus.data?.enabled),
    retry: false,
  })

  const analysis = useQuery({
    queryKey: ['template-docx-analysis', activeTemplate?.id, tenantId],
    queryFn: () => api.getLegalTemplateDocxAnalysis(activeTemplate!.id, tenantId!),
    enabled: phase === 'editor' && !!activeTemplate?.id && !!tenantId,
    refetchInterval: false,
    staleTime: 60_000,
  })

  const refreshAnalysis = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
    void analysis.refetch()
  }, [analysis, queryClient])

  const handlePlaceholdersApplied = useCallback(async () => {
    if (!activeTemplate?.id || !tenantId) return
    try {
      const updated = await api.getLegalTemplate(activeTemplate.id, tenantId)
      setActiveTemplate(updated)
      setEditorRevision((v) => v + 1)
      setWordModified(false)
      void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
      void analysis.refetch()
    } catch {
      refreshAnalysis()
    }
  }, [activeTemplate?.id, tenantId, queryClient, analysis, refreshAnalysis])

  const finishWorkspace = useCallback(async () => {
    if (!activeTemplate?.id || !tenantId) {
      onCancel()
      return
    }
    setClosing(true)
    try {
      if (phase === 'editor' && onlyofficeStatus.data?.enabled) {
        await editorRef.current?.closeAndWaitForSave()
      }
      const updated = await api.getLegalTemplate(activeTemplate.id, tenantId)
      setActiveTemplate(updated)
      void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
      onDone(updated)
    } finally {
      setClosing(false)
    }
  }, [
    activeTemplate?.id,
    tenantId,
    onDone,
    onCancel,
    queryClient,
    phase,
    onlyofficeStatus.data?.enabled,
  ])

  const [creatingStarter, setCreatingStarter] = useState<boolean | null>(null)

  const createBlank = useMutation({
    mutationFn: async (starter: boolean) => {
      setCreatingStarter(starter)
      if (!tenantId) throw new Error('Выберите организацию')
      if (!title.trim()) throw new Error('Укажите название шаблона')
      if (!docType) throw new Error('Выберите тип документа')
      return api.createBlankLegalTemplateDocx(tenantId, {
        title: title.trim(),
        doc_type: docType,
        description: description.trim() || undefined,
        starter,
      })
    },
    onSuccess: (tpl) => {
      setCreatingStarter(null)
      setActiveTemplate(tpl)
      setPhase('editor')
      void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
    },
    onError: () => setCreatingStarter(null),
  })

  const uploadDocx = useMutation({
    mutationFn: async (file: File) => {
      if (!tenantId) throw new Error('Выберите организацию')
      if (!title.trim()) throw new Error('Укажите название шаблона')
      if (!docType) throw new Error('Выберите тип документа')
      const form = new FormData()
      form.set('title', title.trim())
      form.set('doc_type', docType)
      if (description.trim()) form.set('description', description.trim())
      form.append('file', file)
      return api.createLegalTemplateDocx(tenantId, form)
    },
    onSuccess: (tpl) => {
      setActiveTemplate(tpl)
      setPhase('editor')
      void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
    },
  })

  const saveMeta = useMutation({
    mutationFn: async () => {
      if (!tenantId || !activeTemplate?.id) throw new Error('Шаблон не создан')
      return api.updateLegalTemplate(activeTemplate.id, tenantId, {
        title: title.trim(),
        description: description.trim() || undefined,
      })
    },
    onSuccess: (tpl) => {
      setActiveTemplate(tpl)
      setMetaSaved(true)
      void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
    },
  })

  const replaceDocx = useMutation({
    mutationFn: async (file: File) => {
      if (!tenantId || !activeTemplate?.id) throw new Error('Шаблон не создан')
      return api.uploadLegalTemplateDocx(activeTemplate.id, tenantId, file)
    },
    onSuccess: (tpl) => {
      setActiveTemplate(tpl)
      setEditorRevision((v) => v + 1)
      setWordModified(false)
      void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
      void analysis.refetch()
    },
  })

  const setupError =
    createBlank.error ?? uploadDocx.error ?? saveMeta.error ?? replaceDocx.error

  const canCreate = Boolean(tenantId && title.trim() && docType)
  const onlyOfficeReady = Boolean(onlyofficeStatus.data?.enabled)

  const editorTitle = useMemo(() => {
    if (isEdit) return 'Редактирование Word-шаблона'
    if (forkFrom) return 'Новый шаблон на основе копии'
    return 'Создание Word-шаблона'
  }, [forkFrom, isEdit])

  const setupPanel = (
    <div className="flex h-full flex-col gap-4 p-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{editorTitle}</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Укажите параметры и выберите, с чего начать документ. После создания откроется редактор Word слева
          и панель плейсхолдеров справа.
        </p>
      </div>

      {!tenantId && (
        <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Выберите организацию в верхней панели.
        </div>
      )}

      <Input
        label="Название шаблона"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Договор поставки (ТОО Пример)"
        required
      />
      <Input
        label="Описание"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Краткое описание для юристов"
      />
      <Select
        label="Тип документа"
        value={docType}
        onChange={(e) => setDocType(e.target.value)}
        options={CONTRACT_TEMPLATE_OPTIONS}
        disabled={isEdit}
      />

      {!onlyOfficeReady && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          OnlyOffice не настроен — документ можно загрузить, но встроенный редактор будет недоступен.
        </div>
      )}

      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-700">Документ Word</p>
        <div className="grid gap-2">
          <Button
            type="button"
            variant="primary"
            className="h-10 justify-start text-xs"
            disabled={!canCreate}
            loading={createBlank.isPending && creatingStarter === true}
            onClick={() => createBlank.mutate(true)}
          >
            <Sparkles className="h-4 w-4" />
            Создать с типовыми плейсхолдерами
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 justify-start text-xs"
            disabled={!canCreate}
            loading={createBlank.isPending && creatingStarter === false}
            onClick={() => createBlank.mutate(false)}
          >
            <FilePlus2 className="h-4 w-4" />
            Пустой документ
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 justify-start text-xs"
            disabled={!canCreate}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            Загрузить свой .docx
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) uploadDocx.mutate(file)
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {setupError && (
        <p className="text-xs text-red-600">
          {setupError instanceof ApiError
            ? setupError.message
            : setupError instanceof Error
              ? setupError.message
              : 'Ошибка'}
        </p>
      )}

      <div className="mt-auto flex justify-end gap-2 border-t border-slate-100 pt-3">
        <Button type="button" variant="outline" onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </div>
  )

  const sidebarPanel = phase === 'setup' ? setupPanel : (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 border-b border-slate-100 p-3">
        <div className="flex items-center gap-2">
          <Badge className="bg-blue-100 text-blue-800">
            <FileType className="mr-1 inline h-3 w-3" /> Word
          </Badge>
          {activeTemplate?.docx_filename && (
            <span className="truncate text-[11px] text-slate-500">{activeTemplate.docx_filename}</span>
          )}
        </div>

        <Input
          label="Название"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setMetaSaved(false)
          }}
          className="text-xs"
        />
        <Input
          label="Описание"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value)
            setMetaSaved(false)
          }}
          className="text-xs"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-xs"
            loading={saveMeta.isPending}
            disabled={!title.trim()}
            onClick={() => saveMeta.mutate()}
          >
            Сохранить описание
          </Button>
          {metaSaved && !saveMeta.isPending && (
            <span className="text-[11px] text-emerald-600">Описание сохранено</span>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-xs"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" /> Заменить файл
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) replaceDocx.mutate(file)
              e.target.value = ''
            }}
          />
        </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
          Слева — Word, справа — проверка бота и ручная правка плейсхолдеров.
          Правки Word сохраняются автоматически; статус — в заголовке.
        </p>
        <WordSaveStatus modified={wordModified} className="text-[11px]" />
      </div>

      <div className="min-h-0 flex-1 overflow-hidden p-3">
        {dataset.data?.sections ? (
          <TemplatePlaceholderFixPanel
            sections={dataset.data.sections}
            analysis={analysis.data}
            analysisLoading={analysis.isFetching}
            onRefreshAnalysis={refreshAnalysis}
            templateId={activeTemplate?.id}
            tenantId={tenantId ?? undefined}
            onPlaceholdersApplied={handlePlaceholdersApplied}
          />
        ) : (
          <p className="text-xs text-slate-500">Загрузка полей анкеты…</p>
        )}
      </div>

      <div className="shrink-0 flex justify-end gap-2 border-t border-slate-100 p-3">
        <Button type="button" variant="outline" onClick={() => void finishWorkspace()} disabled={closing}>
          Закрыть
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={closing}
          disabled={closing}
          onClick={() => void finishWorkspace()}
        >
          Готово
        </Button>
      </div>
    </div>
  )

  const leftPanel = phase === 'setup' ? (
    <div className="flex h-full min-h-[480px] flex-col items-center justify-center bg-slate-50 p-8 text-center">
      <FileType className="h-12 w-12 text-blue-400" />
      <p className="mt-4 max-w-md text-sm font-medium text-slate-800">
        Редактор Word откроется после создания документа
      </p>
      <p className="mt-2 max-w-sm text-xs text-slate-500">
        Справа задайте название и выберите: типовой шаблон с плейсхолдерами, пустой файл или загрузка своего .docx.
      </p>
    </div>
  ) : onlyofficeConfig.isLoading ? (
    <div className="flex h-full items-center justify-center text-sm text-slate-500">Подключение к OnlyOffice…</div>
  ) : onlyofficeConfig.error || !onlyOfficeReady ? (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="text-sm text-amber-800">
        {onlyofficeConfig.error instanceof Error
          ? onlyofficeConfig.error.message
          : 'OnlyOffice недоступен. Шаблон сохранён — скачайте файл и отредактируйте локально.'}
      </p>
      {activeTemplate?.id && tenantId && (
        <a
          href={api.getLegalTemplateDocxUrl(activeTemplate.id, tenantId)}
          className="text-sm font-medium text-blue-600 hover:underline"
          download
        >
          Скачать {activeTemplate.docx_filename ?? 'template.docx'}
        </a>
      )}
    </div>
  ) : onlyofficeConfig.data ? (
    <OnlyOfficeEditor
      ref={editorRef}
      editorConfig={onlyofficeConfig.data}
      className="h-full min-h-0"
      onDocumentModified={setWordModified}
    />
  ) : null

  return (
    <DocumentPageLayout
      backLabel="К списку шаблонов"
      onBackClick={() => void finishWorkspace()}
      header={(
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="truncate text-base font-semibold text-slate-900">{editorTitle}</h2>
          {phase === 'editor' && onlyOfficeReady && <WordSaveStatus modified={wordModified} />}
        </div>
      )}
      left={leftPanel}
      right={sidebarPanel}
      defaultRightWidth={400}
      minLeft={520}
      minRight={320}
      rightPadding={false}
    />
  )
}
