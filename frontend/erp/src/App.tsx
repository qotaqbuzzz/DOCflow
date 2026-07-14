import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AppShell } from '@/components/layout/AppShell'
import { RequireAuth } from '@/components/routing/RequireAuth'
import { AuthLayout } from '@/components/routing/AuthLayout'
import Contracts from '@/pages/Contracts'
import ContractCreateHub from '@/pages/ContractCreateHub'
import ContractsExpiring from '@/pages/ContractsExpiring'
import ContractDetail from '@/pages/ContractDetail'
import DocumentDetail from '@/pages/DocumentDetail'
import LawyerWorkspace from '@/pages/LawyerWorkspace'
import UsersAdmin from '@/pages/UsersAdmin'
import OrganizationsAdmin from '@/pages/OrganizationsAdmin'
import CompanyCard from '@/pages/CompanyCard'
import Counterparties from '@/pages/Counterparties'
import CounterpartyDetail from '@/pages/CounterpartyDetail'
import Login from '@/pages/Login'
import Register from '@/pages/Register'
import { LegacyCreateDocumentRedirect } from '@/components/routing/LegacyRedirects'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route element={<RequireAuth />}>
            <Route element={<AuthLayout />}>
              <Route element={<AppShell />}>
                <Route index element={<Navigate to="/contracts" replace />} />
                <Route path="contracts" element={<Contracts />} />
                <Route path="contracts/new" element={<ContractCreateHub />} />
                <Route path="contracts/expiring" element={<ContractsExpiring />} />
                <Route path="contracts/:id" element={<ContractDetail />} />
                <Route path="documents/:id" element={<DocumentDetail />} />
                <Route path="legal/templates" element={<LawyerWorkspace />} />
                <Route path="counterparties" element={<Counterparties />} />
                <Route path="counterparties/:id" element={<CounterpartyDetail />} />
                <Route path="company" element={<CompanyCard />} />
                <Route path="admin/organizations" element={<OrganizationsAdmin />} />
                <Route path="admin/users" element={<UsersAdmin />} />
                <Route path="inbox" element={<Navigate to="/contracts?tab=pipeline" replace />} />
                <Route path="dashboard" element={<Navigate to="/contracts" replace />} />
                <Route path="review" element={<Navigate to="/contracts?tab=pipeline" replace />} />
                <Route path="documents/new" element={<LegacyCreateDocumentRedirect />} />
                <Route path="*" element={<Navigate to="/contracts" replace />} />
              </Route>
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
