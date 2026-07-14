import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

export interface ContractOnlyOfficeHandle {
  closeAndWaitForSave: (timeoutMs?: number) => Promise<void>
  getDraftId: () => string | null
}

export interface DocumentPreviewTarget {
  documentId: string
  filename: string
  mimeType?: string
  status?: string
  category?: string | null
}

export interface TemplatePreviewState {
  title: string
  format?: 'text' | 'docx'
  text?: string
  html?: string
  filename?: string
  templateId?: string
  tenantId?: string
  /** Bust preview cache after template file changes (e.g. updated_at). */
  revision?: string | null
  fields?: Record<string, unknown>
  docType?: string
  category?: string | null
}

export interface ContractDraftState {
  draftId: string | null
  contentKey: string | null
  wordModified: boolean
  fieldsStale: boolean
}

interface DocumentPreviewContextValue {
  preview: DocumentPreviewTarget | null
  templatePreview: TemplatePreviewState | null
  contractDraft: ContractDraftState
  onlyOfficeHandleRef: React.MutableRefObject<ContractOnlyOfficeHandle | null>
  openPreview: (target: DocumentPreviewTarget) => void
  openTemplatePreview: (state: TemplatePreviewState) => void
  closePreview: () => void
  closeDocumentPreview: () => void
  closeTemplatePreview: () => void
  setContractDraft: (patch: Partial<ContractDraftState>) => void
  registerOnlyOfficeHandle: (handle: ContractOnlyOfficeHandle | null) => void
  closeOnlyOfficeAndWaitForSave: (timeoutMs?: number) => Promise<void>
  applyFieldsToContractDraft: () => void
  fieldsApplyNonce: number
}

const DocumentPreviewContext = createContext<DocumentPreviewContextValue | null>(null)

const EMPTY_DRAFT: ContractDraftState = {
  draftId: null,
  contentKey: null,
  wordModified: false,
  fieldsStale: false,
}

export function DocumentPreviewProvider({ children }: { children: ReactNode }) {
  const [preview, setPreview] = useState<DocumentPreviewTarget | null>(null)
  const [templatePreview, setTemplatePreview] = useState<TemplatePreviewState | null>(null)
  const [contractDraft, setContractDraftState] = useState<ContractDraftState>(EMPTY_DRAFT)
  const [fieldsApplyNonce, setFieldsApplyNonce] = useState(0)
  const onlyOfficeHandleRef = useRef<ContractOnlyOfficeHandle | null>(null)

  const openPreview = useCallback((target: DocumentPreviewTarget) => {
    setTemplatePreview(null)
    setPreview(target)
  }, [])

  const openTemplatePreview = useCallback((state: TemplatePreviewState) => {
    setTemplatePreview(state)
  }, [])

  const closeDocumentPreview = useCallback(() => {
    setPreview(null)
  }, [])

  const closePreview = useCallback(() => {
    setPreview(null)
    setTemplatePreview(null)
    setContractDraftState(EMPTY_DRAFT)
  }, [])

  const closeTemplatePreview = useCallback(() => {
    setTemplatePreview(null)
    setContractDraftState(EMPTY_DRAFT)
  }, [])

  const setContractDraft = useCallback((patch: Partial<ContractDraftState>) => {
    setContractDraftState((prev) => ({ ...prev, ...patch }))
  }, [])

  const registerOnlyOfficeHandle = useCallback((handle: ContractOnlyOfficeHandle | null) => {
    onlyOfficeHandleRef.current = handle
  }, [])

  const closeOnlyOfficeAndWaitForSave = useCallback(async (timeoutMs = 12_000) => {
    await onlyOfficeHandleRef.current?.closeAndWaitForSave(timeoutMs)
  }, [])

  const applyFieldsToContractDraft = useCallback(() => {
    setFieldsApplyNonce((n) => n + 1)
    setContractDraftState((prev) => ({ ...prev, fieldsStale: false, wordModified: false }))
  }, [])

  const value = useMemo(
    () => ({
      preview,
      templatePreview,
      contractDraft,
      onlyOfficeHandleRef,
      openPreview,
      openTemplatePreview,
      closePreview,
      closeDocumentPreview,
      closeTemplatePreview,
      setContractDraft,
      registerOnlyOfficeHandle,
      closeOnlyOfficeAndWaitForSave,
      applyFieldsToContractDraft,
      fieldsApplyNonce,
    }),
    [
      preview,
      templatePreview,
      contractDraft,
      openPreview,
      openTemplatePreview,
      closePreview,
      closeDocumentPreview,
      closeTemplatePreview,
      setContractDraft,
      registerOnlyOfficeHandle,
      closeOnlyOfficeAndWaitForSave,
      applyFieldsToContractDraft,
      fieldsApplyNonce,
    ],
  )

  return (
    <DocumentPreviewContext.Provider value={value}>
      {children}
    </DocumentPreviewContext.Provider>
  )
}

export function useDocumentPreview() {
  const ctx = useContext(DocumentPreviewContext)
  if (!ctx) throw new Error('useDocumentPreview must be used within DocumentPreviewProvider')
  return ctx
}
