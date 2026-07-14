import { describe, expect, it } from 'vitest'
import {
  CREATE_HIDDEN_SECTION_IDS,
  isFieldVisibleForCardMode,
  isSectionVisibleForCardMode,
  SYSTEM_FIELD_PATHS,
} from '@/lib/fieldTiers'

describe('fieldTiers', () => {
  it('hides archive and table sections during create', () => {
    expect(isSectionVisibleForCardMode('storage', 'archive', 'create')).toBe(false)
    expect(isSectionVisibleForCardMode('lines', 'registry', 'create')).toBe(false)
    expect(CREATE_HIDDEN_SECTION_IDS.has('lines')).toBe(true)
  })

  it('shows registry legal section in create and view', () => {
    expect(isSectionVisibleForCardMode('legal', 'registry', 'create')).toBe(true)
    expect(isSectionVisibleForCardMode('legal', 'registry', 'view')).toBe(true)
  })

  it('shows contract type in create mode', () => {
    expect(isFieldVisibleForCardMode('admin.document_type', undefined, 'create', 'create')).toBe(true)
    expect(isFieldVisibleForCardMode('admin.category', 'registry', 'create', 'create')).toBe(false)
    expect(isFieldVisibleForCardMode('admin.contract_id', undefined, 'create', 'create')).toBe(true)
    expect(isFieldVisibleForCardMode('financial.currency', undefined, 'create', 'create')).toBe(true)
  })

  it('never shows system paths', () => {
    expect(SYSTEM_FIELD_PATHS.has('admin.parent_document_id')).toBe(true)
    expect(isFieldVisibleForCardMode('admin.parent_document_id', undefined, 'create', 'view')).toBe(false)
  })
})
