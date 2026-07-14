import { useMemo } from 'react'
import { ConstructorPartiesStep } from '@/components/contracts/create-wizard/ConstructorPartiesStep'
import { ConstructorQuestionnaireStep } from '@/components/contracts/create-wizard/ConstructorQuestionnaireStep'
import {
  applyConstructorAnswersToFields,
  enrichFieldsFromConstruct,
  fieldsToConstructorAnswers,
} from '@/lib/constructorFieldSync'
import type { ConstructorSpec } from '@/lib/constructorTypes'
import { getFieldValue } from '@/lib/fieldPaths'

interface ConstructorDocumentFieldsProps {
  spec: ConstructorSpec
  fields: Record<string, unknown>
  onChange?: (fields: Record<string, unknown>) => void
  readOnly?: boolean
  compact?: boolean
}

export function ConstructorDocumentFields({
  spec,
  fields,
  onChange,
  readOnly = false,
  compact = false,
}: ConstructorDocumentFieldsProps) {
  const answers = useMemo(() => fieldsToConstructorAnswers(fields, spec), [fields, spec])

  const emit = (nextFields: Record<string, unknown>) => {
    onChange?.(enrichFieldsFromConstruct(nextFields))
  }

  const contractId = String(getFieldValue(fields, 'admin.contract_id') ?? getFieldValue(fields, 'contract_number') ?? '')
  const signingDate = String(getFieldValue(fields, 'admin.signing_date') ?? getFieldValue(fields, 'contract_date') ?? '')

  return (
    <div className={compact ? 'mb-3 space-y-4' : 'mb-4 space-y-6'}>
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-slate-900">Реквизиты</h3>
        </div>
        <div className={compact ? 'grid gap-3 p-4 sm:grid-cols-1' : 'grid gap-3 p-4 sm:grid-cols-2'}>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Номер договора</label>
            <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
              {contractId || <span className="text-slate-400">—</span>}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">Дата подписания</label>
            <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
              {signingDate || <span className="text-slate-400">—</span>}
            </div>
          </div>
        </div>
      </div>
      <ConstructorQuestionnaireStep
        spec={spec}
        answers={answers}
        compact={compact}
        readOnly={readOnly}
        onChange={(nextAnswers) => emit(applyConstructorAnswersToFields(fields, spec, nextAnswers))}
      />
      <ConstructorPartiesStep
        fields={fields}
        onChange={(partiesFields) => emit(applyConstructorAnswersToFields(partiesFields, spec, answers))}
      />
    </div>
  )
}
