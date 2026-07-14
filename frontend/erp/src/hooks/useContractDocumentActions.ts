import { useCallback, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  api,
  downloadDocumentFinalPdf,
  downloadDocumentFile,
  EDITABLE_DOCUMENT_STATUSES,
  FINALIZED_DOCUMENT_STATUSES,
} from '@/lib/api'
import { saveDocumentDraft } from '@/lib/saveDocumentDraft'
import { canEditContractDraft } from '@/lib/executor'
import { useUser } from '@/context/UserContext'

export function useContractDocumentActions(documentId?: string | null, contractStatus?: string | null) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { currentUser } = useUser()
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  const document = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api.getDocument(documentId!),
    enabled: !!documentId,
  })

  const extraction = useQuery({
    queryKey: ['document-extraction', documentId],
    queryFn: () => api.getDocumentExtraction(documentId!),
    enabled: !!documentId,
  })

  const doc = document.data
  const isEditableDoc = doc ? EDITABLE_DOCUMENT_STATUSES.has(doc.status) : false
  const isFinalizedDoc = doc ? FINALIZED_DOCUMENT_STATUSES.has(doc.status) : false
  const canEdit = canEditContractDraft(contractStatus, currentUser?.role, documentId) && isEditableDoc

  const saveMutation = useMutation({
    mutationFn: (fields: Record<string, unknown>) => saveDocumentDraft(documentId!, fields),
    onMutate: () => setSaveState('saving'),
    onSuccess: async (data) => {
      setSaveState('saved')
      if (doc?.category === 'legal' && doc.filename?.toLowerCase().endsWith('.docx')) {
        try {
          await api.refreshDocumentDocx(documentId!, data.fields_json as Record<string, unknown>)
        } catch {
          /* best-effort */
        }
      }
      queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      queryClient.invalidateQueries({ queryKey: ['document-extraction', documentId] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
    },
    onError: () => setSaveState('error'),
  })

  const reopenMutation = useMutation({
    mutationFn: () => api.reopenDocument(documentId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['document', documentId] })
      queryClient.invalidateQueries({ queryKey: ['contracts'] })
      navigate(`/documents/${documentId}?edit=1`)
    },
    onError: (err) => window.alert(err instanceof Error ? err.message : 'Не удалось переоткрыть'),
  })

  const handleSaveDraft = useCallback(() => {
    const fields = extraction.data?.fields_json
    if (!documentId || !fields || Object.keys(fields).length === 0) return
    saveMutation.mutate(fields as Record<string, unknown>)
  }, [documentId, extraction.data?.fields_json, saveMutation])

  const handleEdit = useCallback(() => {
    if (!documentId) return
    navigate(`/documents/${documentId}?edit=1`)
  }, [documentId, navigate])

  const handleOpenWord = useCallback(() => {
    if (!documentId) return
    navigate(`/documents/${documentId}`)
  }, [documentId, navigate])

  const handleDownloadPdf = useCallback(async () => {
    if (!documentId || !doc) return
    try {
      if (doc.has_final_pdf) {
        await downloadDocumentFinalPdf(documentId, doc.final_pdf_filename ?? 'contract.pdf')
      } else {
        await downloadDocumentFile(documentId, doc.filename ?? 'document')
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Не удалось скачать')
    }
  }, [documentId, doc])

  return {
    document,
    doc,
    canEdit,
    isFinalizedDoc,
    isEditableDoc,
    saveState,
    saving: saveMutation.isPending,
    reopening: reopenMutation.isPending,
    handleSaveDraft,
    handleEdit,
    handleOpenWord,
    handleDownloadPdf,
    handleReopen: () => reopenMutation.mutate(),
  }
}
