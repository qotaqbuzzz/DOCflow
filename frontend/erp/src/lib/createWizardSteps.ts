import type { ContractCreateMode } from '@/lib/navigation'

export type CreateWizardStep =
  | 'method'
  | 'type'
  | 'templates'
  | 'confirm'
  | 'upload'
  | 'text'
  | 'editor'
  | 'questionnaire'
  | 'parties'
  | 'construct_confirm'

const VALID_STEPS = new Set<CreateWizardStep>([
  'method',
  'type',
  'templates',
  'confirm',
  'upload',
  'text',
  'editor',
  'questionnaire',
  'parties',
  'construct_confirm',
])

export function isCreateWizardStep(value: string | null): value is CreateWizardStep {
  return !!value && VALID_STEPS.has(value as CreateWizardStep)
}

export function sourceStepForMode(mode: ContractCreateMode): CreateWizardStep {
  if (mode === 'construct') return 'questionnaire'
  if (mode === 'template') return 'editor'
  if (mode === 'upload') return 'upload'
  return 'text'
}

export function resolveCreateWizardStep(params: URLSearchParams): CreateWizardStep {
  const explicit = params.get('step')
  if (isCreateWizardStep(explicit)) return explicit

  const mode = params.get('mode') as ContractCreateMode | null
  const templateId = params.get('template_id')
  const docType = params.get('doc_type')
  const constructorId = params.get('constructor_id')

  if (mode === 'construct') {
    if (explicit === 'construct_confirm') return 'construct_confirm'
    if (explicit === 'parties') return 'parties'
    if (constructorId && docType) return 'questionnaire'
    if (docType) return 'type'
    return 'method'
  }
  if (mode === 'template' && templateId && docType) {
    if (explicit === 'confirm') return 'confirm'
    if (explicit === 'templates') return 'templates'
    return 'editor'
  }
  if (mode === 'template' && docType) return 'type'
  if (mode === 'template') return 'type'
  if (mode === 'upload') return docType ? 'upload' : 'type'
  if (mode === 'text') return docType ? 'text' : 'type'
  return 'method'
}

export const WIZARD_STEP_LABELS = ['Способ', 'Тип договора', 'Источник', 'Проверка', 'Конструктор'] as const

export const CONSTRUCT_WIZARD_STEP_LABELS = [
  'Способ',
  'Тип договора',
  'Анкета',
  'Стороны',
  'Проверка',
] as const

export function wizardStepLabels(mode?: ContractCreateMode | null) {
  return mode === 'construct' ? CONSTRUCT_WIZARD_STEP_LABELS : WIZARD_STEP_LABELS
}

export function wizardStepIndex(step: CreateWizardStep, mode?: ContractCreateMode | null): number {
  if (mode === 'construct') {
    if (step === 'method') return 0
    if (step === 'type') return 1
    if (step === 'questionnaire') return 2
    if (step === 'parties') return 3
    if (step === 'construct_confirm') return 4
    return 0
  }
  if (step === 'method') return 0
  if (step === 'type') return 1
  if (step === 'templates' || step === 'upload' || step === 'text') return 2
  if (step === 'confirm') return 3
  return 4
}
