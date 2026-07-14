import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { ContractWorkspace } from '@/components/contracts/ContractWorkspace'
import { normalizeDocumentId } from '@/hooks/useDocumentNavigation'

export default function DocumentDetail() {
  const { id: rawId } = useParams<{ id: string }>()
  const id = rawId ? normalizeDocumentId(rawId) : undefined
  const [searchParams] = useSearchParams()
  const initialEditMode = searchParams.get('edit') === '1' || searchParams.get('edit') === 'fields' || searchParams.get('autofill') === '1'

  const document = useQuery({
    queryKey: ['document', id],
    queryFn: () => api.getDocument(id!),
    enabled: !!id,
  })

  if (!id) {
    return <p className="p-6 text-slate-500">Документ не найден</p>
  }

  if (document.isLoading && !document.data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400">
        <span className="mr-2 h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
        Загрузка…
      </div>
    )
  }

  return (
    <ContractWorkspace
      documentId={id}
      backHref="/contracts"
      backLabel="К договорам"
      initialEditMode={initialEditMode}
    />
  )
}


export function ContractDocumentRedirect({ documentId }: { documentId: string }) {
  return <Navigate to={`/documents/${documentId}`} replace />
}
