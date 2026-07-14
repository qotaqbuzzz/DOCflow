import type { ConstructorQuestion, ConstructorAnswers } from '@/lib/constructorTypes'

function resolvePath(answers: ConstructorAnswers, path: string): unknown {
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

export function evaluateConstructorWhen(
  when: ConstructorQuestion['visible_when'],
  answers: ConstructorAnswers,
): boolean {
  if (!when) return true
  const value = resolvePath(answers, when.path)
  if ('equals' in when) return value === when.equals
  if ('in' in when && when.in) return when.in.includes(String(value))
  if ('not_in' in when && when.not_in) return !when.not_in.includes(String(value ?? ''))
  return true
}

export function isConstructorQuestionVisible(
  question: ConstructorQuestion,
  answers: ConstructorAnswers,
): boolean {
  return evaluateConstructorWhen(question.visible_when, answers)
}

export function mergeConstructorAnswers(
  raw: Record<string, unknown>,
  specQuestions: ConstructorQuestion[],
): ConstructorAnswers {
  const merged: ConstructorAnswers = { ...raw }
  const construct: Record<string, unknown> =
    merged.construct && typeof merged.construct === 'object'
      ? { ...(merged.construct as Record<string, unknown>) }
      : {}
  for (const q of specQuestions) {
    if (!q.maps_to?.startsWith('construct.')) continue
    const key = q.maps_to.slice('construct.'.length)
    if (q.id in raw) construct[key] = raw[q.id]
  }
  if (Object.keys(construct).length) merged.construct = construct
  return merged
}

export function validateConstructorAnswers(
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
