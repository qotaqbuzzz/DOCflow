import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { clearAuthToken, isAuthenticated } from '@/lib/auth'
import {
  setCurrentUser,
  userRoleLabel,
  type CurrentUser,
} from '@/lib/executor'
import { useTenant } from '@/context/TenantContext'

interface UserContextValue {
  currentUser: CurrentUser | null
  isLoading: boolean
  logout: () => void
  userRoleLabel: (role: string) => string
}

const UserContext = createContext<UserContextValue | null>(null)

function toCurrentUser(data: {
  id: string
  full_name: string
  role: string
}): CurrentUser {
  return { id: data.id, full_name: data.full_name, role: data.role }
}

export function UserProvider({ children }: { children: ReactNode }) {
  const { tenantId, setTenantId } = useTenant()
  const queryClient = useQueryClient()

  const session = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.authMe(),
    enabled: isAuthenticated(),
    retry: false,
  })

  const currentUser = useMemo(() => {
    if (!session.data) return null
    return toCurrentUser(session.data)
  }, [session.data])

  useEffect(() => {
    setCurrentUser(currentUser)
    if (currentUser?.id) {
      queryClient.invalidateQueries({ queryKey: ['tenants'] })
      queryClient.invalidateQueries({ queryKey: ['company-profile'] })
    }
  }, [currentUser, queryClient])

  useEffect(() => {
    const homeTenant = session.data?.tenant_id
    if (homeTenant && homeTenant !== tenantId) {
      setTenantId(homeTenant)
    }
  }, [session.data?.tenant_id, tenantId, setTenantId])

  const logout = useCallback(() => {
    clearAuthToken()
    setCurrentUser(null)
    queryClient.clear()
    window.location.href = '/login'
  }, [queryClient])

  const value = useMemo(
    () => ({
      currentUser,
      isLoading: session.isLoading,
      logout,
      userRoleLabel,
    }),
    [currentUser, session.isLoading, logout],
  )

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>
}

export function useUser() {
  const ctx = useContext(UserContext)
  if (!ctx) throw new Error('useUser must be used within UserProvider')
  return ctx
}
