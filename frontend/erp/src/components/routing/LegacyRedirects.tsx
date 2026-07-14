import { Navigate, useSearchParams } from 'react-router-dom'
import { buildCreateContractUrl, type ContractCreateMode } from '@/lib/navigation'

/** Redirect legacy /documents/new URLs to the contract create wizard. */
export function LegacyCreateDocumentRedirect() {
  const [params] = useSearchParams()
  const mode = params.get('mode') as ContractCreateMode | null
  const rest = new URLSearchParams(params)
  rest.delete('mode')
  rest.delete('category')
  const base = buildCreateContractUrl({
    step: 'method',
    mode: mode ?? undefined,
  })
  const suffix = rest.toString()
  return <Navigate to={suffix ? `${base}${base.includes('?') ? '&' : '?'}${suffix}` : base} replace />
}
