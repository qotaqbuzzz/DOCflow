import { getFieldValue, setFieldValue } from '@/lib/fieldPaths'
import type { ConstructorAnswers, ConstructorSpec } from '@/lib/constructorTypes'
import { mergeConstructorAnswers } from '@/lib/constructorVisibility'


const VAT_MODE_TO_RATE: Record<string, string> = {
  with_vat: '12',
  without_vat: '0',
  exempt: '0',
  vat_on_top: '12',
}

const PAYMENT_METHOD_MAP: Record<string, string> = {
  bank: 'bank_transfer',
  cash: 'cash',
  any: 'any',
}

/** Map construct.* answers into dataset paths for the Word placeholder form. */
export function enrichFieldsFromConstruct(fields: Record<string, unknown>): Record<string, unknown> {
  const construct = fields.construct
  if (!construct || typeof construct !== 'object') return fields
  const c = construct as Record<string, unknown>
  let next = fields

  const setIfEmpty = (path: string, value: unknown) => {
    if (value == null || value === '') return
    const current = getFieldValue(next, path)
    if (current != null && current !== '') return
    next = setFieldValue(next, path, value)
  }

  if (c.vat_mode) setIfEmpty('financial.vat_rate', VAT_MODE_TO_RATE[String(c.vat_mode)] ?? '')
  if (c.payment_method) {
    setIfEmpty('financial.payment_method', PAYMENT_METHOD_MAP[String(c.payment_method)] ?? String(c.payment_method))
  }
  if (c.contract_end_date) setIfEmpty('admin.effective_date', c.contract_end_date)
  if (c.contract_end_date) setIfEmpty('lifecycle.expiration_date', c.contract_end_date)

  return next
}

export const DEFAULT_SUPPLY_CONSTRUCTOR_ID = 'supply_contract_v1'

function resolveMappingValue(answers: ConstructorAnswers, path: string): unknown {
  if (!path) return undefined
  if (path in answers) return answers[path]
  if (path.startsWith('construct.')) {
    const key = path.slice('construct.'.length)
    const construct = answers.construct
    if (construct && typeof construct === 'object' && key in construct) {
      return (construct as Record<string, unknown>)[key]
    }
  }
  const parts = path.split('.')
  let cur: unknown = answers
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

/** Detect constructor-driven documents (created via legal constructor). */
export function resolveConstructorId(
  fields: Record<string, unknown>,
  _hintDocType?: string | null,
): string | null {
  if (fields._constructor_draft === true) {
    return DEFAULT_SUPPLY_CONSTRUCTOR_ID
  }
  if (typeof fields._constructor_id === 'string' && fields._constructor_id) {
    return fields._constructor_id
  }
  const construct = fields.construct
  if (construct && typeof construct === 'object' && Object.keys(construct as object).length > 0) {
    return DEFAULT_SUPPLY_CONSTRUCTOR_ID
  }
  return null
}

/** Map stored document fields → constructor questionnaire answers. */
export function fieldsToConstructorAnswers(
  fields: Record<string, unknown>,
  spec: ConstructorSpec,
): ConstructorAnswers {
  const answers: Record<string, unknown> = {}
  const construct =
    fields.construct && typeof fields.construct === 'object'
      ? (fields.construct as Record<string, unknown>)
      : undefined

  for (const section of spec.sections) {
    for (const question of section.questions) {
      if (!question.maps_to?.startsWith('construct.')) continue
      const key = question.maps_to.slice('construct.'.length)
      const value = construct?.[key]
      if (value != null && value !== '') {
        answers[question.id] = value
      }
    }
  }

  return mergeConstructorAnswers(answers, spec.sections.flatMap((s) => s.questions))
}

/** Apply constructor answers (+ optional parties patch) back into document fields. */
export function applyConstructorAnswersToFields(
  baseFields: Record<string, unknown>,
  spec: ConstructorSpec,
  rawAnswers: ConstructorAnswers,
  partiesPatch?: Record<string, unknown>,
): Record<string, unknown> {
  let next: Record<string, unknown> = partiesPatch
    ? { ...baseFields, ...partiesPatch }
    : { ...baseFields }

  const construct: Record<string, unknown> =
    next.construct && typeof next.construct === 'object'
      ? { ...(next.construct as Record<string, unknown>) }
      : {}

  for (const section of spec.sections) {
    for (const question of section.questions) {
      if (!question.maps_to?.startsWith('construct.')) continue
      const key = question.maps_to.slice('construct.'.length)
      const value = rawAnswers[question.id]
      if (value != null && value !== '') {
        construct[key] = value
      }
    }
  }

  next = { ...next, construct }
  next._constructor_id = spec.constructor_id
  if (!next.doc_type) next.doc_type = spec.doc_type

  const merged = mergeConstructorAnswers(rawAnswers, spec.sections.flatMap((s) => s.questions))
  for (const mapping of spec.field_mappings ?? []) {
    const value = resolveMappingValue(merged, mapping.from)
    if (value != null && value !== '') {
      next = setFieldValue(next, mapping.to, value)
    }
  }

  const financial = next.financial
  if (!financial || typeof financial !== 'object') {
    next = { ...next, financial: { currency: 'KZT' } }
  } else if (!(financial as Record<string, unknown>).currency) {
    next = {
      ...next,
      financial: { ...(financial as Record<string, unknown>), currency: 'KZT' },
    }
  }

  return enrichFieldsFromConstruct(next)
}
