import type { ConstructorAnswers, ConstructorSpec } from '@/lib/constructorTypes'
import {
  isConstructorQuestionVisible,
  mergeConstructorAnswers,
} from '@/lib/constructorVisibility'
import { getFieldValue } from '@/lib/fieldPaths'
import { contractDocTypeLabel } from '@/lib/fieldSelectOptions'
import { Badge } from '@/components/ui/Badge'

interface ConstructorConfirmStepProps {
  spec: ConstructorSpec
  answers: ConstructorAnswers
  partiesFields: Record<string, unknown>
  docType: string
}

function labelForOption(
  spec: ConstructorSpec,
  questionId: string,
  value: unknown,
): string {
  for (const section of spec.sections) {
    for (const q of section.questions) {
      if (q.id !== questionId) continue
      const opt = q.options?.find((o) => o.value === value)
      return opt?.label ?? String(value ?? '—')
    }
  }
  return String(value ?? '—')
}

export function ConstructorConfirmStep({
  spec,
  answers,
  partiesFields,
  docType,
}: ConstructorConfirmStepProps) {
  const merged = mergeConstructorAnswers(
    answers,
    spec.sections.flatMap((s) => s.questions),
  )

  const seller = String(getFieldValue(partiesFields, 'parties[role=seller].legal_name') ?? '—')
  const buyer = String(getFieldValue(partiesFields, 'parties[role=buyer].legal_name') ?? '—')

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Проверьте условия договора</h2>
        <p className="mt-1 text-sm text-slate-600">
          Убедитесь, что выбранные параметры и стороны указаны верно, затем создайте документ.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge>{contractDocTypeLabel(docType)}</Badge>
        <Badge className="bg-violet-100 text-violet-800">Конструктор</Badge>
      </div>

      <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-3">
          <dt className="text-sm text-slate-500">Продавец</dt>
          <dd className="text-sm font-medium text-slate-900 sm:col-span-2">{seller}</dd>
        </div>
        <div className="grid gap-1 px-4 py-3 sm:grid-cols-3">
          <dt className="text-sm text-slate-500">Покупатель</dt>
          <dd className="text-sm font-medium text-slate-900 sm:col-span-2">{buyer}</dd>
        </div>
        {spec.sections.map((section) =>
          section.questions
            .filter((q) => isConstructorQuestionVisible(q, merged))
            .map((q) => (
              <div key={q.id} className="grid gap-1 px-4 py-3 sm:grid-cols-3">
                <dt className="text-sm text-slate-500">{q.label}</dt>
                <dd className="text-sm font-medium text-slate-900 sm:col-span-2">
                  {q.type === 'date'
                    ? String(answers[q.id] ?? '—')
                    : labelForOption(spec, q.id, answers[q.id])}
                </dd>
              </div>
            )),
        )}
      </dl>
    </div>
  )
}
