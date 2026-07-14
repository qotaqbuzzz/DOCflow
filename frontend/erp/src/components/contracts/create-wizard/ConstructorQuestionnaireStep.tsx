import { useMemo } from 'react'
import type { ConstructorAnswers, ConstructorSpec } from '@/lib/constructorTypes'
import {
  isConstructorQuestionVisible,
  mergeConstructorAnswers,
} from '@/lib/constructorVisibility'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'

interface ConstructorQuestionnaireStepProps {
  spec: ConstructorSpec
  answers: ConstructorAnswers
  onChange: (answers: ConstructorAnswers) => void
  compact?: boolean
  readOnly?: boolean
}

export function ConstructorQuestionnaireStep({
  spec,
  answers,
  onChange,
  compact = false,
  readOnly = false,
}: ConstructorQuestionnaireStepProps) {
  const merged = useMemo(
    () =>
      mergeConstructorAnswers(
        answers,
        spec.sections.flatMap((s) => s.questions),
      ),
    [answers, spec.sections],
  )

  const visibleQuestions = useMemo(() => {
    const items: Array<{ sectionTitle: string; question: (typeof spec.sections)[0]['questions'][0] }> = []
    for (const section of spec.sections) {
      for (const question of section.questions) {
        if (isConstructorQuestionVisible(question, merged)) {
          items.push({ sectionTitle: section.title, question })
        }
      }
    }
    return items
  }, [spec.sections, merged])

  const answered = visibleQuestions.filter(({ question }) => {
    const v = answers[question.id]
    return v != null && String(v).trim() !== ''
  }).length

  const setAnswer = (id: string, value: string) => {
    if (readOnly) return
    onChange({ ...answers, [id]: value })
  }

  let lastSection = ''

  return (
    <div className={cn('space-y-6', compact && 'space-y-4')}>
      {!compact && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{spec.title}</h2>
            {spec.description && (
              <p className="mt-1 text-sm text-slate-600">{spec.description}</p>
            )}
          </div>
          <p className="text-sm text-slate-500">
            Заполнено {answered} из {visibleQuestions.length}
          </p>
        </div>
      )}
      {compact && (
        <p className="text-xs text-slate-500">
          Условия договора · заполнено {answered} из {visibleQuestions.length}
        </p>
      )}

      {visibleQuestions.map(({ sectionTitle, question }) => {
        const showHeading = sectionTitle !== lastSection
        if (showHeading) lastSection = sectionTitle
        const value = String(answers[question.id] ?? '')

        return (
          <div key={question.id} className="space-y-3">
            {showHeading && (
              <h3 className={cn(
                'border-b border-slate-100 pb-2 font-semibold uppercase tracking-wide text-slate-700',
                compact ? 'text-xs' : 'text-sm',
              )}
              >
                {sectionTitle}
              </h3>
            )}
            <fieldset disabled={readOnly}>
              <legend className={cn('font-medium text-slate-900', compact ? 'text-xs' : 'text-sm')}>
                {question.label}
              </legend>
              {question.type === 'date' ? (
                <div className="mt-2 max-w-xs">
                  <Input
                    type="date"
                    value={value}
                    disabled={readOnly}
                    onChange={(e) => setAnswer(question.id, e.target.value)}
                  />
                </div>
              ) : (
                <div className={cn('mt-2 space-y-2', compact && 'space-y-1.5')}>
                  {(question.options ?? []).map((opt) => (
                    <label
                      key={opt.value}
                      className={cn(
                        'flex items-start gap-3 rounded-lg border transition-colors',
                        compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5 text-sm',
                        readOnly ? 'cursor-default' : 'cursor-pointer',
                        value === opt.value
                          ? 'border-blue-400 bg-blue-50/50'
                          : 'border-slate-200 hover:border-slate-300',
                      )}
                    >
                      <input
                        type="radio"
                        name={question.id}
                        value={opt.value}
                        checked={value === opt.value}
                        disabled={readOnly}
                        onChange={() => setAnswer(question.id, opt.value)}
                        className="mt-0.5"
                      />
                      <span className="text-slate-800">{opt.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          </div>
        )
      })}
    </div>
  )
}
