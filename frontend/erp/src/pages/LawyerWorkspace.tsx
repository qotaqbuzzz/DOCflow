import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { useUser } from '@/context/UserContext'
import { canManageLegalTemplates } from '@/lib/executor'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import { PageToolbar } from '@/components/ui/PageToolbar'
import { DocumentPageLayout } from '@/components/documents/DocumentPageLayout'
import { TemplatePreview } from '@/components/documents/TemplatePreview'
import { LegalTemplateForm } from '@/components/legal/LegalTemplateForm'
import { TemplateWordWorkspace } from '@/components/legal/TemplateWordWorkspace'
import { buildCreateContractUrl } from '@/lib/navigation'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import type { LegalTemplate } from '@/lib/types'
import type { TemplatePreviewState } from '@/context/DocumentPreviewContext'
import { TemplateGrid } from '@/components/legal/TemplateGrid'
import { EntityRowActions } from '@/components/ui/EntityRowActions'
import { ConfirmDangerDialog } from '@/components/ui/ConfirmDangerDialog'
import { buildTemplatePreviewState, dedupeTemplates } from '@/lib/legalTemplatePreview'
import {
  ArrowLeft,
  Copy,
  Eye,
  FileType,
  FileText,
  FilePenLine,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react'

interface WordWorkspaceState {
  template?: LegalTemplate | null
  fork?: LegalTemplate | null
}

export default function LawyerWorkspace() {
  const { tenantId } = useTenant()
  const { currentUser } = useUser()
  const canManageTemplates = canManageLegalTemplates(currentUser?.role)
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [textEditorOpen, setTextEditorOpen] = useState(false)
  const [editing, setEditing] = useState<LegalTemplate | null>(null)
  const [forkFrom, setForkFrom] = useState<LegalTemplate | null>(null)
  const [previewState, setPreviewState] = useState<TemplatePreviewState | null>(null)
  const [viewingTemplate, setViewingTemplate] = useState<LegalTemplate | null>(null)
  const [wordWorkspace, setWordWorkspace] = useState<WordWorkspaceState | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LegalTemplate | null>(null)

  const templates = useQuery({
    queryKey: ['legal-templates', tenantId],
    queryFn: () => api.getLegalTemplates(tenantId ?? undefined),
    enabled: !!tenantId,
  })

  const remove = useMutation({
    mutationFn: ({ id }: { id: string }) => {
      if (!tenantId) throw new Error('Выберите tenant')
      return api.deleteLegalTemplate(id, tenantId)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['legal-templates'] }),
  })

  const filtered = useMemo(() => {
    const list = dedupeTemplates(templates.data?.items ?? [])
    const q = search.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.doc_type.toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q),
    )
  }, [templates.data?.items, search])

  const customCount = (templates.data?.items ?? []).filter((t) => !t.is_builtin).length

  useEffect(() => {
    if (canManageTemplates) return
    setPreviewState(null)
    setViewingTemplate(null)
    setTextEditorOpen(false)
    setWordWorkspace(null)
    setEditing(null)
    setForkFrom(null)
  }, [canManageTemplates])

  const backToList = () => {
    setPreviewState(null)
    setViewingTemplate(null)
    setTextEditorOpen(false)
    setWordWorkspace(null)
    setEditing(null)
    setForkFrom(null)
  }

  const closeTextEditor = () => {
    setTextEditorOpen(false)
    setEditing(null)
    setForkFrom(null)
  }

  const openCreateWord = () => {
    setEditing(null)
    setForkFrom(null)
    setPreviewState(null)
    setViewingTemplate(null)
    setTextEditorOpen(false)
    setWordWorkspace({})
  }

  const openCreateText = () => {
    setEditing(null)
    setForkFrom(null)
    setPreviewState(null)
    setViewingTemplate(null)
    setWordWorkspace(null)
    setTextEditorOpen(true)
  }

  const openTemplateView = (tpl: LegalTemplate) => {
    setViewingTemplate(tpl)
    setPreviewState(buildTemplatePreviewState(tpl, tenantId ?? undefined))
    setTextEditorOpen(false)
    setWordWorkspace(null)
    setEditing(null)
    setForkFrom(null)
  }

  const openEdit = (tpl: LegalTemplate) => {
    if (tpl.template_format === 'docx' && tpl.is_builtin) {
      openTemplateView(tpl)
      return
    }
    if (tpl.template_format === 'docx' && !tpl.is_builtin) {
      setWordWorkspace({ template: tpl })
      setViewingTemplate(tpl)
      setPreviewState(buildTemplatePreviewState(tpl, tenantId ?? undefined))
      setTextEditorOpen(false)
      setEditing(null)
      setForkFrom(null)
      return
    }
    setViewingTemplate(tpl)
    setEditing(tpl)
    setForkFrom(null)
    setPreviewState(buildTemplatePreviewState(tpl, tenantId ?? undefined))
    setWordWorkspace(null)
    setTextEditorOpen(true)
  }

  const openFork = (tpl: LegalTemplate) => {
    const fork = {
      ...tpl,
      id: '',
      title: `${tpl.title} (копия)`,
      is_builtin: false,
    }
    if (tpl.template_format === 'docx') {
      setWordWorkspace({ fork })
      setViewingTemplate(null)
      setPreviewState(null)
      setTextEditorOpen(false)
      setEditing(null)
      setForkFrom(null)
      return
    }
    setViewingTemplate(tpl)
    setEditing(null)
    setForkFrom(fork)
    setPreviewState(buildTemplatePreviewState(tpl, tenantId ?? undefined))
    setWordWorkspace(null)
    setTextEditorOpen(true)
  }

  const handleTextSaved = () => {
    backToList()
    queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
  }

  const handleWordDone = (tpl: LegalTemplate) => {
    openTemplateView(tpl)
    void queryClient.invalidateQueries({ queryKey: ['legal-templates'] })
  }

  const openWordEditor = () => {
    if (viewingTemplate) {
      setWordWorkspace({ template: viewingTemplate })
      setTextEditorOpen(false)
    }
  }

  const handleDelete = (tpl: LegalTemplate) => {
    if (!canManageTemplates || tpl.is_builtin) return
    setDeleteTarget(tpl)
  }

  const confirmDelete = () => {
    if (!deleteTarget) return
    const tpl = deleteTarget
    const isOpen = viewingTemplate?.id === tpl.id || wordWorkspace?.template?.id === tpl.id
    remove.mutate(
      { id: tpl.id },
      {
        onSuccess: () => {
          setDeleteTarget(null)
          if (isOpen) backToList()
        },
      },
    )
  }


  const deleteDialog = (
    <ConfirmDangerDialog
      open={!!deleteTarget}
      title="Удалить шаблон?"
      description={deleteTarget ? `Шаблон «${deleteTarget.title}» будет удалён без возможности восстановления.` : ''}
      confirmLabel="Удалить"
      loading={remove.isPending}
      onCancel={() => setDeleteTarget(null)}
      onConfirm={confirmDelete}
    />
  )

  const editorTemplate = editing ?? forkFrom
  const editorTitle =
    editing && !editing.is_builtin ? 'Редактировать шаблон' : forkFrom ? 'Копия шаблона' : 'Новый текстовый шаблон'

  if (wordWorkspace) {
    if (!canManageTemplates) return null
    return (
      <TemplateWordWorkspace
        template={wordWorkspace.template}
        forkFrom={wordWorkspace.fork}
        onDone={handleWordDone}
        onCancel={backToList}
      />
    )
  }

  const pageHeader = (
    <div className="flex items-center gap-2">
      <Link
        to="/contracts"
        className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-blue-600 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">К договорам</span>
      </Link>
      <h2 className="text-lg font-semibold text-slate-900">Шаблоны договоров</h2>
    </div>
  )

  const statsAndToolbar = (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Шаблоны</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{templates.data?.items.length ?? '—'}</p>
          <p className="mt-1 text-xs text-slate-500">встроенных и пользовательских</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Свои шаблоны</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{customCount}</p>
          <p className="mt-1 text-xs text-slate-500">создано юристом</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Быстрые действия</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={buildCreateContractUrl({ step: 'method' })}>
              <Button variant="primary" className="h-8 text-xs">
                <Plus className="h-3.5 w-3.5" /> Создать документ
              </Button>
            </Link>
            <Link to={buildCreateContractUrl({ step: 'method', mode: 'upload' })}>
              <Button variant="outline" className="h-8 text-xs">
                <Upload className="h-3.5 w-3.5" /> Загрузить
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      <PageToolbar>
        <div className="min-w-[200px] flex-1">
          <Input
            label="Поиск"
            placeholder="Название или тип документа..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Button variant="primary" onClick={openCreateWord} disabled={!tenantId || !canManageTemplates}>
          <FileType className="h-4 w-4" /> Word шаблон
        </Button>
        <Button variant="outline" onClick={openCreateText} disabled={!tenantId || !canManageTemplates}>
          <FileText className="h-4 w-4" /> Текстовый
        </Button>
      </PageToolbar>

      {!canManageTemplates && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Просмотр и использование шаблонов доступны всем. Создавать и редактировать шаблоны могут только юрист и администратор.
        </div>
      )}

      {!tenantId && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Выберите tenant в верхней панели, чтобы создавать и редактировать шаблоны.
        </div>
      )}
    </>
  )

  const templateGrid = (
    <TemplateGrid
      templates={filtered}
      isLoading={templates.isLoading}
      columns="three"
      showBodyPreview
      emptyDescription={search ? 'Попробуйте другой запрос' : 'Создайте первый юридический шаблон'}
      emptyAction={canManageTemplates ? (
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={openCreateWord} disabled={!tenantId}>
            <FileType className="h-4 w-4" /> Word шаблон
          </Button>
          <Button variant="outline" onClick={openCreateText} disabled={!tenantId}>
            <FileText className="h-4 w-4" /> Текстовый
          </Button>
        </div>
      ) : undefined}
      renderActions={(tpl) => {
        const createUrl = buildCreateContractUrl({
          step: 'confirm',
          mode: 'template',
          docType: tpl.doc_type,
          templateId: tpl.id,
        })
        return (
          <div className="flex items-center justify-between gap-2">
            <Link to={createUrl}>
              <Button variant="primary" className="h-8 text-xs">
                <FileText className="h-3.5 w-3.5" /> Использовать
              </Button>
            </Link>
            <EntityRowActions
              items={[
                {
                  id: 'preview',
                  label: 'Превью',
                  icon: <Eye className="h-4 w-4" />,
                  onClick: () => openTemplateView(tpl),
                },
                {
                  id: 'edit',
                  label: tpl.is_builtin ? 'Копировать' : 'Изменить',
                  icon: tpl.is_builtin ? <Copy className="h-4 w-4" /> : <Pencil className="h-4 w-4" />,
                  hidden: !canManageTemplates,
                  onClick: () => (tpl.is_builtin ? openFork(tpl) : openEdit(tpl)),
                },
                {
                  id: 'delete',
                  label: 'Удалить',
                  icon: <Trash2 className="h-4 w-4" />,
                  variant: 'danger',
                  hidden: !canManageTemplates || tpl.is_builtin,
                  onClick: () => handleDelete(tpl),
                },
              ]}
            />
          </div>
        )
      }}
    />
  )

  const canUseWordEditor =
    canManageTemplates &&
    viewingTemplate?.template_format === 'docx' &&
    !viewingTemplate?.is_builtin &&
    Boolean(viewingTemplate?.id)

  const templateToolsPanel = viewingTemplate ? (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-slate-100 p-4">
        <button
          type="button"
          onClick={backToList}
          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          К списку шаблонов
        </button>
        <h3 className="mt-3 text-sm font-semibold text-slate-900">{viewingTemplate.title}</h3>
        <p className="mt-0.5 text-xs text-slate-500">{contractDocTypeLabel(viewingTemplate.doc_type)}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge className={viewingTemplate.is_builtin ? '' : 'bg-emerald-100 text-emerald-800'}>
            {viewingTemplate.is_builtin ? 'Встроенный' : 'Свой'}
          </Badge>
          {viewingTemplate.template_format === 'docx' && (
            <Badge className="bg-blue-100 text-blue-800">
              <FileType className="mr-1 inline h-3 w-3" /> Word
            </Badge>
          )}
        </div>
        {viewingTemplate.description && (
          <p className="mt-3 text-xs leading-relaxed text-slate-600">{viewingTemplate.description}</p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {textEditorOpen && canManageTemplates ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{editorTitle}</p>
              {!forkFrom && (
                <button
                  type="button"
                  onClick={closeTextEditor}
                  className="text-xs text-blue-600 hover:underline"
                >
                  Только просмотр
                </button>
              )}
            </div>
            <LegalTemplateForm
              template={editorTemplate}
              onSuccess={handleTextSaved}
              onCancel={textEditorOpen && previewState && !forkFrom ? closeTextEditor : backToList}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Действия</p>
            <Link to={buildCreateContractUrl({
              step: 'confirm',
              mode: 'template',
              docType: viewingTemplate.doc_type,
              templateId: viewingTemplate.id,
            })}
            >
              <Button variant="primary" className="h-9 w-full justify-start text-xs">
                <FileText className="h-4 w-4" /> Создать договор
              </Button>
            </Link>
            {canUseWordEditor && (
              <Button variant="primary" className="h-9 w-full justify-start text-xs" onClick={openWordEditor}>
                <FilePenLine className="h-4 w-4" /> Редактировать в Word
              </Button>
            )}
            {canManageTemplates && (
              viewingTemplate.is_builtin ? (
                <Button variant="outline" className="h-9 w-full justify-start text-xs" onClick={() => openFork(viewingTemplate)}>
                  <Copy className="h-4 w-4" /> Копировать шаблон
                </Button>
              ) : (
                <>
                  <Button variant="outline" className="h-9 w-full justify-start text-xs" onClick={() => openEdit(viewingTemplate)}>
                    <Pencil className="h-4 w-4" /> Редактировать
                  </Button>
                  <Button
                    variant="outline"
                    className="h-9 w-full justify-start text-xs text-red-700 hover:border-red-200 hover:bg-red-50"
                    loading={remove.isPending}
                    onClick={() => handleDelete(viewingTemplate)}
                  >
                    <Trash2 className="h-4 w-4" /> Удалить
                  </Button>
                </>
              )
            )}
          </div>
        )}
      </div>

      {canManageTemplates && textEditorOpen && editing && !editing.is_builtin && editing.id && (
        <div className="shrink-0 border-t border-slate-100 p-4">
          <Button
            variant="outline"
            className="h-9 w-full text-xs text-red-700 hover:border-red-200 hover:bg-red-50"
            loading={remove.isPending}
            onClick={() => handleDelete(editing)}
          >
            <Trash2 className="h-4 w-4" /> Удалить шаблон
          </Button>
        </div>
      )}
    </div>
  ) : null

  const previewPanel = previewState ? (
    <TemplatePreview state={previewState} fill className="h-full min-h-0 border-0 shadow-none" />
  ) : null

  if (textEditorOpen && !previewState) {
    if (!canManageTemplates) return null
    return (
      <div className="space-y-4">
        {pageHeader}
        <Card className="p-4">
          <button
            type="button"
            onClick={backToList}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            К списку шаблонов
          </button>
          <h3 className="mt-2 text-sm font-semibold text-slate-900">{editorTitle}</h3>
          <div className="mt-4">
            <LegalTemplateForm template={editorTemplate} onSuccess={handleTextSaved} onCancel={backToList} />
          </div>
        </Card>
      </div>
    )
  }

  if (!previewState || !viewingTemplate) {
    return (
      <>
        <div className="space-y-4">
          {pageHeader}
          {statsAndToolbar}
          {templateGrid}
        </div>
        {deleteDialog}
      </>
    )
  }

  return (
    <>
      <DocumentPageLayout
        backLabel="К списку шаблонов"
        onBackClick={backToList}
        header={<h2 className="truncate text-base font-semibold text-slate-900">{viewingTemplate.title}</h2>}
        left={previewPanel}
        right={templateToolsPanel}
        defaultRightWidth={textEditorOpen ? 380 : 280}
        minLeft={480}
        minRight={240}
        rightPadding={false}
      />
      {deleteDialog}
    </>
  )
}
