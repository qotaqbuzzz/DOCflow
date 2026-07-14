import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { getStoredUserId } from '@/lib/executor'
import type { Tenant } from '@/lib/types'

const STORAGE_KEY = 'erp-tenant-id'

interface TenantContextValue {
  tenants: Tenant[]
  tenantId: string | null
  tenant: Tenant | null
  setTenantId: (id: string | null) => void
  isLoading: boolean
}

const TenantContext = createContext<TenantContextValue | null>(null)

export function TenantProvider({ children }: { children: ReactNode }) {
  const [tenantId, setTenantIdState] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEY),
  )

  const { data: tenants = [], isLoading } = useQuery({
    queryKey: ['tenants', getStoredUserId()],
    queryFn: api.getTenants,
  })

  const setTenantId = useCallback((id: string | null) => {
    setTenantIdState(id)
    if (id) localStorage.setItem(STORAGE_KEY, id)
    else localStorage.removeItem(STORAGE_KEY)
  }, [])

  useEffect(() => {
    if (!tenants.length) return
    if (tenantId && tenants.some((t) => t.id === tenantId)) return
    setTenantId(tenants[0].id)
  }, [tenantId, tenants, setTenantId])

  const tenant = useMemo(
    () => tenants.find((t) => t.id === tenantId) ?? null,
    [tenants, tenantId],
  )

  const value = useMemo(
    () => ({ tenants, tenantId, tenant, setTenantId, isLoading }),
    [tenants, tenantId, tenant, setTenantId, isLoading],
  )

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>
}

export function useTenant() {
  const ctx = useContext(TenantContext)
  if (!ctx) throw new Error('useTenant must be used within TenantProvider')
  return ctx
}
