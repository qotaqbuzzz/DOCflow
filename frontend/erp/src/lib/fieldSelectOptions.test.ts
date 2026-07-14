import { describe, expect, it } from 'vitest'
import { entityTypeDisplayLabel, normalizeEntityTypeValue } from './fieldSelectOptions'

describe('normalizeEntityTypeValue', () => {
  it('maps legacy codes to Kazakhstan OPF values', () => {
    expect(normalizeEntityTypeValue('LLP')).toBe('TOO')
    expect(normalizeEntityTypeValue('JSC')).toBe('AO')
    expect(normalizeEntityTypeValue('DMCC')).toBe('foreign')
  })

  it('maps Russian abbreviations', () => {
    expect(normalizeEntityTypeValue('ТОО')).toBe('TOO')
    expect(normalizeEntityTypeValue('АО')).toBe('AO')
    expect(normalizeEntityTypeValue('ИП')).toBe('IE')
  })
})

describe('entityTypeDisplayLabel', () => {
  it('shows Russian label for legacy JSC', () => {
    expect(entityTypeDisplayLabel('JSC')).toContain('АО')
  })
})
