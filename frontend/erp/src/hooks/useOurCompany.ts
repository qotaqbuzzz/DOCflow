import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import type { CompanyProfile } from '@/lib/types'

/** Current tenant + company card profile for «наша организация». */
export function useOurCompany() {
  const { tenantId, tenant } = useTenant()
  const company = useQuery({
    queryKey: ['company-profile', tenantId],
    queryFn: () => api.getCompanyProfile(tenantId!),
    enabled: !!tenantId,
    staleTime: 60_000,
  })

  const profile: CompanyProfile | null = company.data?.profile ?? null
  const legalName = profile?.legal_name?.trim() || tenant?.name?.trim() || ''
  const bin = profile?.bin?.trim() || tenant?.bin?.trim() || ''

  return {
    tenant,
    profile,
    legalName,
    bin,
    isLoading: company.isLoading,
  }
}
