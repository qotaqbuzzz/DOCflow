import { describe, expect, it } from 'vitest'
import { resolveContractDatasetId } from './contractDatasets'

describe('resolveContractDatasetId', () => {
  it('keeps template-bound dataset instead of generic trade fallback', () => {
    const fields = {
      doc_type: 'supply_contract',
      _template_id: 'builtin:supply_contract',
      _dataset_id: 'legal_supply_contract',
    }
    expect(
      resolveContractDatasetId(fields, {
        category: 'legal',
        hintDocType: 'supply_contract',
        extractionDatasetId: 'legal_trade_contract',
      }),
    ).toBe('legal_supply_contract')
  })

  it('prefers template dataset hint from bound template metadata', () => {
    const fields = { doc_type: 'service_contract', _template_id: 'builtin:service_contract' }
    expect(
      resolveContractDatasetId(fields, {
        category: 'legal',
        hintTemplateDatasetId: 'legal_service_contract',
      }),
    ).toBe('legal_service_contract')
  })
})
