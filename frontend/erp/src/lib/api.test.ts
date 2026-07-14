import { describe, expect, it } from 'vitest'

describe('api module', () => {
  it('exports api client', async () => {
    const { api } = await import('./api')
    expect(api.getTenants).toBeTypeOf('function')
    expect(api.getDocuments).toBeTypeOf('function')
    expect(api.getReviewQueue).toBeTypeOf('function')
    expect(api.ingestTextDocument).toBeTypeOf('function')
    expect(api.createCounterparty).toBeTypeOf('function')
  })
})
