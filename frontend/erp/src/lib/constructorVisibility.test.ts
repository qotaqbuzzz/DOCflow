import { describe, expect, it } from 'vitest'
import { evaluateConstructorWhen, isConstructorQuestionVisible } from './constructorVisibility'
import type { ConstructorQuestion } from './constructorTypes'

describe('constructorVisibility', () => {
  const endDateQuestion: ConstructorQuestion = {
    id: 'contract_end_date',
    type: 'date',
    label: 'Дата окончания',
    visible_when: { path: 'construct.contract_term', equals: 'fixed_date' },
  }

  it('hides conditional question when branch not taken', () => {
    const answers = { construct: { contract_term: 'until_fulfilled' } }
    expect(isConstructorQuestionVisible(endDateQuestion, answers)).toBe(false)
  })

  it('shows conditional question when branch matches', () => {
    const answers = { construct: { contract_term: 'fixed_date' } }
    expect(isConstructorQuestionVisible(endDateQuestion, answers)).toBe(true)
  })

  it('evaluateConstructorWhen supports equals', () => {
    expect(
      evaluateConstructorWhen({ path: 'construct.vat_mode', equals: 'with_vat' }, {
        construct: { vat_mode: 'with_vat' },
      }),
    ).toBe(true)
  })
})
