import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { CreateDocumentForm } from '@/components/documents/CreateDocumentForm'
import { DocumentPageLayout } from '@/components/documents/DocumentPageLayout'
import { TemplatePreview } from '@/components/documents/TemplatePreview'
import { ContractCreateOnlyOfficePreview } from '@/components/documents/ContractCreateOnlyOfficePreview'
import { ContractWorkspace } from '@/components/contracts/ContractWorkspace'
import {
  DocumentReviewActionButtons,
  type DocumentFieldsActions,
} from '@/components/documents/DocumentFieldsPanel'
import { useDocumentPreview } from '@/context/DocumentPreviewContext'
import { useTenant } from '@/context/TenantContext'
import { buildCreateContractUrl, type ContractCreateMode } from '@/lib/navigation'
import {
  resolveCreateWizardStep,
  sourceStepForMode,
  type CreateWizardStep,
} from '@/lib/createWizardSteps'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import { resolveTemplateForDocType } from '@/lib/resolveLegalTemplate'
import type { ConstructorAnswers, ConstructorQuestion } from '@/lib/constructorTypes'
import {
  isConstructorQuestionVisible,
  mergeConstructorAnswers,
} from '@/lib/constructorVisibility'
import {
  clearWizardConstructorState,
  getWizardConstructorState,
  setWizardConstructorState,
} from '@/lib/wizardConstructorState'
import type { DocumentUploadResponse, LegalTemplate } from '@/lib/types'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { MethodStep } from './MethodStep'
import { ContractTypeStep } from './ContractTypeStep'
import { TemplatePickerStep } from './TemplatePickerStep'
import { ConfirmStep } from './ConfirmStep'
import { SourceConfirmStep } from './SourceConfirmStep'
import { UploadSourceStep } from './UploadSourceStep'
import { TextSourceStep } from './TextSourceStep'
import { ConstructorQuestionnaireStep } from './ConstructorQuestionnaireStep'
import { ConstructorPartiesStep } from './ConstructorPartiesStep'
import { ConstructorConfirmStep } from './ConstructorConfirmStep'
import { ConstructorDocxPreview } from './ConstructorDocxPreview'
import {
  clearWizardPending,
  getWizardPendingFile,
  getWizardPendingText,
  setWizardPendingFile,
  setWizardPendingText,
} from '@/lib/wizardPendingState'
import { ArrowLeft, ArrowRight, Loader2, Sparkles, Upload } from 'lucide-react'
import type { ReactNode } from 'react'

function ContractWordPreviewShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-[360px] flex-col">
      <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <p className="text-xs text-slate-600">Редактирование — правки сохраняются автоматически</p>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  )
}

const FORM_PROPS = {
  variant: 'page' as const,
  layoutMode: 'document-page' as const,
  defaultCategory: 'legal',
  defaultTask: 'create_legal',
}

const DEFAULT_CONSTRUCTOR_ID = 'supply_contract_v1'

function WizardShell({
  children,
  footer,
  wide,
}: {
  children: ReactNode
  step?: CreateWizardStep
  mode?: ContractCreateMode | null
  footer?: ReactNode
  wide?: boolean
}) {
  return (
    <div className={wide ? 'space-y-4' : 'mx-auto max-w-5xl space-y-4'}>
      {children}
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          {footer}
        </div>
      )}
    </div>
  )
}

function validateConstructorAnswersLocal(
  spec: { sections: Array<{ questions: ConstructorQuestion[] }> },
  answers: ConstructorAnswers,
): string[] {
  const merged = mergeConstructorAnswers(
    answers,
    spec.sections.flatMap((s) => s.questions),
  )
  const errors: string[] = []
  for (const section of spec.sections) {
    for (const question of section.questions) {
      if (!isConstructorQuestionVisible(question, merged)) continue
      if (question.required === false) continue
      const value = answers[question.id]
      if (value == null || String(value).trim() === '') {
        errors.push(question.label)
      }
    }
  }
  return errors
}

export function ContractCreateWizard() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { tenantId } = useTenant()
  const { templatePreview, preview } = useDocumentPreview()
  const [constructError, setConstructError] = useState<string | null>(null)
  const [createFieldActions, setCreateFieldActions] = useState<DocumentFieldsActions | null>(null)
  const createFieldActionsRef = useRef<DocumentFieldsActions | null>(null)

  const handleCreateActionsChange = useCallback((next: DocumentFieldsActions | null) => {
    createFieldActionsRef.current = next
    setCreateFieldActions((prev) => {
      if (!next) return null
      if (!prev) return next
      const uiChanged = (
        prev.pending !== next.pending
        || prev.processing !== next.processing
        || prev.saveState !== next.saveState
        || prev.saving !== next.saving
        || prev.canSave !== next.canSave
      )
      return uiChanged ? next : prev
    })
  }, [])

  const pendingFile = getWizardPendingFile()
  const pendingText = getWizardPendingText()
  const constructState = getWizardConstructorState()

  const step = resolveCreateWizardStep(params)
  const mode = (params.get('mode') as ContractCreateMode | null) ?? null
  const docType = params.get('doc_type') ?? undefined
  const templateId = params.get('template_id') ?? undefined
  const constructorId = params.get('constructor_id') ?? constructState.constructorId ?? DEFAULT_CONSTRUCTOR_ID
  const preselectedMode = (params.get('mode') as ContractCreateMode | null) ?? undefined

  const constructorSpec = useQuery({
    queryKey: ['legal-constructor', constructorId],
    queryFn: () => api.getLegalConstructor(constructorId),
    enabled: mode === 'construct' && !!constructorId,
  })

  const legalTemplates = useQuery({
    queryKey: ['legal-templates', tenantId],
    queryFn: () => api.getLegalTemplates(tenantId!),
    enabled: !!tenantId && mode === 'template',
    staleTime: 60_000,
  })

  const onlyofficeStatus = useQuery({
    queryKey: ['onlyoffice-status'],
    queryFn: () => api.getOnlyOfficeStatus(),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  })

  const goTo = useCallback(
    (next: Partial<{
      step: CreateWizardStep
      mode: ContractCreateMode
      docType?: string
      templateId?: string
      constructorId?: string
    }>) => {
      const url = buildCreateContractUrl({
        step: next.step ?? step,
        mode: next.mode ?? mode ?? undefined,
        docType: next.docType ?? docType,
        templateId: next.templateId ?? templateId,
        constructorId: next.constructorId ?? constructorId,
      })
      navigate(url)
    },
    [navigate, step, mode, docType, templateId, constructorId],
  )

  const setSearch = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(params)
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') next.delete(key)
        else next.set(key, value)
      }
      setParams(next, { replace: false })
    },
    [params, setParams],
  )

  const onDocumentSuccess = (response: DocumentUploadResponse, options?: { autofill?: boolean; docType?: string }) => {
    clearWizardPending()
    clearWizardConstructorState()
    const qs = new URLSearchParams()
    if (options?.autofill) qs.set('autofill', '1')
    if (options?.docType) qs.set('doc_type', options.docType)
    const suffix = qs.toString()
    navigate(`/documents/${response.id}${suffix ? `?${suffix}` : ''}`)
  }

  const sourceSubmit = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new ApiError('Выберите организацию', 400)
      if (!docType) throw new ApiError('Тип договора не выбран', 400)
      if (mode === 'upload') {
        if (!pendingFile) throw new ApiError('Файл не выбран', 400)
        const response = await api.uploadDocument(
          tenantId,
          pendingFile,
          'legal',
          undefined,
          undefined,
          docType,
        )
        queryClient.invalidateQueries({ queryKey: ['document-extraction', response.id] })
        queryClient.invalidateQueries({ queryKey: ['document', response.id] })
        return response
      }
      if (mode === 'text') {
        if (!pendingText?.content.trim()) throw new ApiError('Вставьте текст договора', 400)
        return api.ingestTextDocument(
          tenantId,
          pendingText.filename.trim(),
          pendingText.content.trim(),
          'legal',
          docType,
        )
      }
      throw new ApiError('Неизвестный способ создания', 400)
    },
    onSuccess: (response) => onDocumentSuccess(response, { autofill: true, docType }),
  })

  const constructSubmit = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new ApiError('Выберите организацию', 400)
      if (!constructorId) throw new ApiError('Конструктор не выбран', 400)
      return api.createFromLegalConstructor(constructorId, {
        tenant_id: tenantId,
        answers: constructState.answers,
        parties_fields: constructState.partiesFields,
        template_id: constructorSpec.data?.template_id,
        save_as_draft: true,
      })
    },
    onSuccess: (response) => onDocumentSuccess(response, { docType }),
  })

  const backButton = (target: ReturnType<typeof buildCreateContractUrl>, label: string) => (
    <Button variant="outline" onClick={() => navigate(target)}>
      <ArrowLeft className="h-4 w-4" /> {label}
    </Button>
  )

  const editorTitle = useMemo(() => {
    if (!docType) return 'Создать из шаблона'
    return `Создать: ${contractDocTypeLabel(docType)}`
  }, [docType])

  if (step === 'method') {
    return (
      <WizardShell step="method" mode={mode}>
        <MethodStep
          selectedMode={preselectedMode ?? mode}
          onSelect={(m) => goTo({ step: 'type', mode: m })}
        />
      </WizardShell>
    )
  }

  if (step === 'type') {
    if (!mode) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    return (
      <WizardShell
        step="type"
        mode={mode}
        footer={(
          <>
            {backButton(buildCreateContractUrl({ step: 'method' }), 'К способу')}
            <span />
          </>
        )}
      >
        <ContractTypeStep
          selectedDocType={docType}
          allowedDocTypes={mode === 'construct' ? ['supply_contract'] : undefined}
          onSelect={(dt) => {
            if (mode === 'construct') {
              setWizardConstructorState({
                constructorId: DEFAULT_CONSTRUCTOR_ID,
                answers: {},
                partiesFields: { doc_type: dt },
              })
              goTo({
                step: 'questionnaire',
                mode: 'construct',
                docType: dt,
                constructorId: DEFAULT_CONSTRUCTOR_ID,
              })
              return
            }
            if (mode === 'template') {
              if (legalTemplates.isLoading) {
                setConstructError('Загрузка шаблонов…')
                return
              }
              const items = legalTemplates.data?.items ?? []
              const resolvedTemplateId = resolveTemplateForDocType(items, dt)
              if (!resolvedTemplateId) {
                setConstructError('Нет шаблона для выбранного типа договора')
                return
              }
              setConstructError(null)
              goTo({ step: 'editor', mode: 'template', docType: dt, templateId: resolvedTemplateId })
              return
            }
            goTo({ step: sourceStepForMode(mode), mode, docType: dt })
          }}
        />
        {constructError && <p className="text-sm text-red-600">{constructError}</p>}
      </WizardShell>
    )
  }

  if (step === 'questionnaire') {
    if (!mode || mode !== 'construct' || !docType || !constructorId) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    const spec = constructorSpec.data
    const missing = spec ? validateConstructorAnswersLocal(spec, constructState.answers) : []
    return (
      <WizardShell
        step="questionnaire"
        mode="construct"
        footer={(
          <>
            {backButton(
              buildCreateContractUrl({ step: 'type', mode: 'construct', docType }),
              'К типу договора',
            )}
            <Button
              variant="primary"
              disabled={!spec || missing.length > 0}
              onClick={() => {
                setConstructError(null)
                if (!spec) return
                const errs = validateConstructorAnswersLocal(spec, constructState.answers)
                if (errs.length) {
                  setConstructError(`Заполните: ${errs.join(', ')}`)
                  return
                }
                goTo({ step: 'parties', mode: 'construct', docType, constructorId })
              }}
            >
              Далее <ArrowRight className="h-4 w-4" />
            </Button>
          </>
        )}
      >
        {constructorSpec.isLoading && (
          <p className="text-sm text-slate-500">Загрузка анкеты…</p>
        )}
        {constructorSpec.error && (
          <p className="text-sm text-red-600">Не удалось загрузить конструктор</p>
        )}
        {spec && (
          <ConstructorQuestionnaireStep
            spec={spec}
            answers={constructState.answers}
            onChange={(answers) => {
              setConstructError(null)
              setWizardConstructorState({ answers })
            }}
          />
        )}
        {constructError && <p className="text-sm text-red-600">{constructError}</p>}
      </WizardShell>
    )
  }

  if (step === 'parties') {
    if (!mode || mode !== 'construct' || !docType || !constructorId) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    return (
      <WizardShell
        step="parties"
        mode="construct"
        footer={(
          <>
            {backButton(
              buildCreateContractUrl({
                step: 'questionnaire',
                mode: 'construct',
                docType,
                constructorId,
              }),
              'К анкете',
            )}
            <Button
              variant="primary"
              onClick={() => goTo({ step: 'construct_confirm', mode: 'construct', docType, constructorId })}
            >
              Далее <ArrowRight className="h-4 w-4" />
            </Button>
          </>
        )}
      >
        <ConstructorPartiesStep
          fields={constructState.partiesFields}
          onChange={(fields) => setWizardConstructorState({ partiesFields: fields })}
        />
      </WizardShell>
    )
  }

  if (step === 'construct_confirm') {
    if (!mode || mode !== 'construct' || !docType || !constructorId) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    const spec = constructorSpec.data
    return (
      <WizardShell
        step="construct_confirm"
        mode="construct"
        wide
        footer={(
          <>
            {backButton(
              buildCreateContractUrl({ step: 'parties', mode: 'construct', docType, constructorId }),
              'К сторонам',
            )}
            <Button
              variant="primary"
              loading={constructSubmit.isPending}
              disabled={!tenantId || !spec}
              onClick={() => constructSubmit.mutate()}
            >
              <Sparkles className="h-4 w-4" /> Создать договор
            </Button>
          </>
        )}
      >
        {spec ? (
          <DocumentPageLayout
            header={<h2 className="text-xl font-bold text-slate-900">Проверка и превью</h2>}
            left={(
              <ConstructorDocxPreview
                constructorId={constructorId}
                tenantId={tenantId ?? undefined}
                templateId={spec.template_id}
                answers={constructState.answers}
                partiesFields={constructState.partiesFields}
                className="min-h-[400px] h-full border border-slate-200 rounded-lg"
              />
            )}
            right={(
              <ConstructorConfirmStep
                spec={spec}
                answers={constructState.answers}
                partiesFields={constructState.partiesFields}
                docType={docType}
              />
            )}
            defaultRightWidth={420}
          />
        ) : (
          <p className="text-sm text-slate-500">Загрузка…</p>
        )}
        {constructSubmit.isError && (
          <p className="text-sm text-red-600">
            {constructSubmit.error instanceof Error ? constructSubmit.error.message : 'Ошибка создания'}
          </p>
        )}
      </WizardShell>
    )
  }

  if (step === 'templates') {
    if (!mode || mode !== 'template' || !docType) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    const handleTemplateSelect = (tpl: LegalTemplate) => {
      setSearch({ step: 'confirm', mode: 'template', doc_type: tpl.doc_type, template_id: tpl.id })
    }
    return (
      <WizardShell
        step="templates"
        mode="template"
        footer={(
          <>
            {backButton(
              buildCreateContractUrl({ step: 'type', mode: 'template', docType }),
              'К типу договора',
            )}
            {templateId ? (
              <Button variant="primary" onClick={() => setSearch({ step: 'confirm' })}>
                Далее <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <span className="text-xs text-slate-500">Выберите шаблон для продолжения</span>
            )}
          </>
        )}
      >
        <TemplatePickerStep
          docType={docType}
          selectedTemplateId={templateId}
          onSelect={handleTemplateSelect}
        />
      </WizardShell>
    )
  }

  if (step === 'confirm') {
    if (!mode || !docType) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }

    if (mode === 'template') {
      if (!templateId) {
        navigate(buildCreateContractUrl({ step: 'method' }))
        return null
      }
      return (
        <WizardShell
          step="confirm"
          mode="template"
          footer={(
            <>
              {backButton(
                buildCreateContractUrl({ step: 'type', mode: 'template', docType }),
                'К типу договора',
              )}
              <Button variant="primary" onClick={() => setSearch({ step: 'editor' })}>
                Открыть конструктор <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}
        >
          <ConfirmStep docType={docType} templateId={templateId} />
        </WizardShell>
      )
    }

    if (mode === 'upload') {
      if (!pendingFile) {
        navigate(buildCreateContractUrl({ step: 'upload', mode: 'upload', docType }))
        return null
      }
      return (
        <WizardShell
          step="confirm"
          mode="upload"
          footer={(
            <>
              {backButton(
                buildCreateContractUrl({ step: 'upload', mode: 'upload', docType }),
                'К загрузке файла',
              )}
              <Button
                variant="primary"
                loading={sourceSubmit.isPending}
                disabled={!tenantId}
                onClick={() => sourceSubmit.mutate()}
              >
                <Upload className="h-4 w-4" /> Загрузить и обработать
              </Button>
            </>
          )}
        >
          <SourceConfirmStep mode="upload" docType={docType} pendingFile={pendingFile} />
          {sourceSubmit.isError && (
            <p className="text-sm text-red-600">
              {sourceSubmit.error instanceof Error ? sourceSubmit.error.message : 'Ошибка загрузки'}
            </p>
          )}
        </WizardShell>
      )
    }

    if (mode === 'text') {
      if (!pendingText) {
        navigate(buildCreateContractUrl({ step: 'text', mode: 'text', docType }))
        return null
      }
      return (
        <WizardShell
          step="confirm"
          mode="text"
          footer={(
            <>
              {backButton(
                buildCreateContractUrl({ step: 'text', mode: 'text', docType }),
                'К вставке текста',
              )}
              <Button
                variant="primary"
                loading={sourceSubmit.isPending}
                disabled={!tenantId}
                onClick={() => sourceSubmit.mutate()}
              >
                <Sparkles className="h-4 w-4" /> Создать и обработать
              </Button>
            </>
          )}
        >
          <SourceConfirmStep mode="text" docType={docType} pendingText={pendingText} />
          {sourceSubmit.isError && (
            <p className="text-sm text-red-600">
              {sourceSubmit.error instanceof Error ? sourceSubmit.error.message : 'Ошибка обработки'}
            </p>
          )}
        </WizardShell>
      )
    }

    navigate(buildCreateContractUrl({ step: 'method' }))
    return null
  }

  if (step === 'upload') {
    if (!mode || mode !== 'upload' || !docType) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    return (
      <WizardShell
        step="upload"
        mode="upload"
        footer={backButton(
          buildCreateContractUrl({ step: 'type', mode: 'upload', docType }),
          'К типу договора',
        )}
      >
        <UploadSourceStep
          docType={docType}
          initialFile={pendingFile}
          onContinue={(file) => {
            setWizardPendingFile(file)
            setSearch({ step: 'confirm' })
          }}
        />
      </WizardShell>
    )
  }

  if (step === 'text') {
    if (!mode || mode !== 'text' || !docType) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }
    return (
      <WizardShell
        step="text"
        mode="text"
        footer={backButton(
          buildCreateContractUrl({ step: 'type', mode: 'text', docType }),
          'К типу договора',
        )}
      >
        <TextSourceStep
          docType={docType}
          initialDraft={pendingText}
          onContinue={(draft) => {
            setWizardPendingText(draft)
            setSearch({ step: 'confirm' })
          }}
        />
      </WizardShell>
    )
  }

  if (step === 'editor') {
    if (!mode || mode !== 'template' || !docType || !templateId) {
      navigate(buildCreateContractUrl({ step: 'method' }))
      return null
    }

    const confirmBackHref = buildCreateContractUrl({ step: 'type', mode: 'template', docType })

    if (preview?.documentId) {
      return (
        <div className="space-y-4">
          <ContractWorkspace
            documentId={preview.documentId}
            title={editorTitle}
            backHref={confirmBackHref}
            backLabel="К проверке выбора"
            initialEditMode
            hintDocType={docType}
          />
        </div>
      )
    }

    const useOnlyOfficePreview = Boolean(
      onlyofficeStatus.data?.enabled &&
      templatePreview?.templateId &&
      templatePreview?.docType,
    )

    const leftPanel = templatePreview ? (
      <ContractWordPreviewShell>
        {useOnlyOfficePreview ? (
          <ContractCreateOnlyOfficePreview state={templatePreview} className="h-full min-h-[320px]" />
        ) : (
          <TemplatePreview state={templatePreview} fill className="h-full min-h-[320px] border-0 shadow-none" />
        )}
      </ContractWordPreviewShell>
    ) : (
      <div className="flex h-full min-h-[360px] items-center justify-center p-8 text-center text-sm text-slate-400">
        Загрузка превью шаблона…
      </div>
    )

    return (
      <div className="space-y-4">
        <DocumentPageLayout
          backHref={confirmBackHref}
          backLabel="К проверке выбора"
          header={(
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                <h2 className="truncate text-sm font-semibold text-slate-900" title={editorTitle}>{editorTitle}</h2>
                <Badge className="shrink-0 px-1.5 py-0 text-[10px]">legal</Badge>
                <Badge status="draft" className="shrink-0 px-1.5 py-0 text-[10px]">черновик</Badge>
              </div>
            </div>
          )}
          toolbar={createFieldActions ? (
            <>
              <DocumentReviewActionButtons
                actions={createFieldActions}
                actionsRef={createFieldActionsRef}
                compactLabels
                saving={createFieldActions.saving}
              />
              {createFieldActions.saveState === 'saving' && (
                <span className="flex items-center gap-1 text-xs text-slate-500">
                  <Loader2 className="h-3 w-3 animate-spin" /> Сохранение…
                </span>
              )}
              {createFieldActions.saveState === 'saved' && (
                <span className="text-xs text-emerald-600">Сохранено</span>
              )}
            </>
          ) : undefined}
          left={leftPanel}
          right={(
            <CreateDocumentForm
              {...FORM_PROPS}
              defaultDocType={docType}
              defaultTemplateId={templateId}
              defaultTab="generate"
              allowedTabs={['generate']}
              pageMode="template"
              onSuccess={onDocumentSuccess}
              externalToolbar
              onActionsChange={handleCreateActionsChange}
            />
          )}
          defaultRightWidth={520}
        />
      </div>
    )
  }

  navigate(buildCreateContractUrl({ step: 'method' }))
  return null
}
