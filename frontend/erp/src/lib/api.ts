import { getAuthToken } from '@/lib/auth'
import { getCurrentUser, getExecutorName, getExecutorUserId, scopeParams } from '@/lib/executor'
import type {
  ConstructorSpec,
  ConstructorSummary,
} from '@/lib/constructorTypes'
import type {
  AuditEvent,
  Contract,
  ContractDetail,
  Counterparty,
  CounterpartyCreatePayload,
  CounterpartyCreateResponse,
  CounterpartyDetail,
  DatasetSummary,
  DocTypeDef,
  Document,
  DocumentComment,
  RelatedDocument,
  DocumentUploadResponse,
  Extraction,
  ExtractionDataset,
  GenerateDocumentPayload,
  InboxScanResponse,
  InboxStatus,
  PageResponse,
  ReviewActionPayload,
  ReviewQueueItem,
  ReopenDocumentResponse,
  SaveDocumentDraftResponse,
  Summary,
  TaskCatalog,
  Tenant,
  User,
  AdminUser,
  CompanyCardResponse,
  CompanyProfile,
  CompletenessReport,
  LegalTemplate,
  LegalTemplatePayload,
} from './types'

// Prefer same-origin API in dev to avoid CORS / loopback issues.
// In prod, set `VITE_API_BASE` (e.g. "https://your-api.example.com/api/v1").
export const API_BASE =
  import.meta.env.VITE_API_BASE?.replace(/\/$/, '') ?? '/api/v1'

export function resolveDocumentFileUrl(documentId: string) {
  return `${API_BASE}/documents/${documentId}/file${qs(scopeParams())}`
}

export async function downloadDocumentFile(documentId: string, filename: string) {
  const res = await fetch(resolveDocumentFileUrl(documentId))
  if (!res.ok) {
    let message = 'Не удалось скачать файл'
    try {
      const body = await res.json()
      if (typeof body?.detail === 'string') message = body.detail
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename || 'document'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function resolveDocumentFinalPdfUrl(documentId: string) {
  return `${API_BASE}/documents/${documentId}/final.pdf${qs(scopeParams())}`
}

export async function downloadDocumentFinalPdf(documentId: string, filename: string) {
  const res = await fetch(resolveDocumentFinalPdfUrl(documentId))
  if (!res.ok) {
    let message = 'Не удалось скачать PDF'
    try {
      const body = await res.json()
      if (typeof body?.detail === 'string') message = body.detail
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename || 'contract.pdf'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function resolveDocumentWordPdfUrl(documentId: string) {
  return `${API_BASE}/documents/${documentId}/word-preview.pdf`
}

export function getLegalTemplateDocxUrl(id: string, tenantId?: string, revision?: string | null) {
  const params = new URLSearchParams()
  if (tenantId) params.set('tenant_id', tenantId)
  if (revision) params.set('v', revision)
  const q = params.toString()
  return `${API_BASE}/legal/templates/${id}/docx${q ? `?${q}` : ''}`
}

export function resolveLegalTemplateWordPdfUrl(templateId: string, tenantId?: string) {
  const q = tenantId ? `?tenant_id=${encodeURIComponent(tenantId)}` : ''
  return `${API_BASE}/legal/templates/${templateId}/word-preview.pdf${q}`
}

const BASE = API_BASE

export const EDITABLE_DOCUMENT_STATUSES = new Set(['draft', 'needs_review', 'pending_approval'])

export const FINALIZED_DOCUMENT_STATUSES = new Set(['loaded', 'approved'])

export const REOPENABLE_DOCUMENT_STATUSES = new Set(['loaded', 'approved', 'rejected'])

export const DOCUMENT_PROCESSING_STATUSES = new Set([
  'processing',
  'uploaded',
  'classifying',
  'extracting',
  'validating',
])

function pollDelay(attempt: number, baseMs = 500, maxMs = 2000): Promise<void> {
  const ms = Math.min(baseMs * 1.25 ** attempt, maxMs)
  return new Promise((resolve) => setTimeout(resolve, ms))
}

class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function formatApiErrorDetail(detail: unknown): string {
  if (detail == null) return 'Request failed'
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const parts = detail.map((item) => {
      if (typeof item === 'string') return item
      if (item && typeof item === 'object') {
        const record = item as { msg?: unknown; loc?: unknown }
        if (typeof record.msg === 'string') {
          const loc = Array.isArray(record.loc) ? record.loc.filter((p) => p !== 'body').join('.') : ''
          return loc ? `${loc}: ${record.msg}` : record.msg
        }
      }
      try {
        return JSON.stringify(item)
      } catch {
        return 'Validation error'
      }
    })
    return parts.join('; ')
  }
  if (typeof detail === 'object') {
    const record = detail as { msg?: unknown; message?: unknown }
    if (typeof record.msg === 'string') return record.msg
    if (typeof record.message === 'string') return record.message
    try {
      return JSON.stringify(detail)
    } catch {
      return 'Request failed'
    }
  }
  return String(detail)
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  const token = getAuthToken()
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...init?.headers,
      },
      ...init,
    })
  } catch {
    throw new ApiError(
      'Failed to reach the API. Start the backend on port 8000 and refresh the page.',
      0,
    )
  }

  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = formatApiErrorDetail(body.detail ?? body.message ?? body)
    } catch {
      // ignore
    }
    if (res.status === 404 && path.includes('/legal/templates')) {
      throw new ApiError(
        'Сервис шаблонов недоступен (404). Перезапустите API: uvicorn src.api.main:app --port 8000 --reload',
        res.status,
      )
    }
    if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/register')) {
      const { clearAuthToken } = await import('@/lib/auth')
      clearAuthToken()
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname
        if (!currentPath.startsWith('/login') && !currentPath.startsWith('/register')) {
          window.location.href = '/login'
        }
      }
    }
    throw new ApiError(detail, res.status)
  }

  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') search.set(key, String(value))
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

export type AuthUser = {
  id: string
  tenant_id: string
  full_name: string
  email: string | null
  role: string
  is_active: boolean
  tenant_ids: string[]
}

export type RegisterPayload = {
  bin: string
  organization_name: string
  industry?: string | null
  admin_full_name: string
  admin_email: string
  password: string
}

export type LoginResponse = {
  access_token: string
  token_type: string
  user: AuthUser
}

export const api = {
  login: (email: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (payload: RegisterPayload) =>
    request<LoginResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  authMe: () => request<AuthUser>('/auth/me'),
  setUserPassword: (userId: string, password: string) =>
    request<{ ok: boolean; user_id: string }>(`/auth/users/${userId}/set-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  getTenants: () => request<Tenant[]>(`/tenants${qs(scopeParams())}`),
  createTenant: (payload: { bin: string; name: string; industry?: string | null; allow_cloud_llm?: boolean }) =>
    request<Tenant>(`/tenants${qs(scopeParams())}`, { method: 'POST', body: JSON.stringify(payload) }),
  getTenantUsers: (tenantId: string) => request<User[]>(`/tenants/${tenantId}/users${qs(scopeParams())}`),
  createTenantUser: (tenantId: string, payload: { full_name: string; email?: string; role?: string }) =>
    request<User>(`/tenants/${tenantId}/users${qs(scopeParams())}`, { method: 'POST', body: JSON.stringify(payload) }),
  updateTenantUser: (tenantId: string, userId: string, payload: { full_name?: string; email?: string; role?: string; is_active?: boolean }) =>
    request<User>(`/tenants/${tenantId}/users/${userId}${qs(scopeParams())}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  getUserTenantAccess: (userId: string) =>
    request<{ user_id: string; tenant_ids: string[] }>(`/users/${userId}/tenant-access${qs(scopeParams())}`),
  getAdminUsers: (params?: { search?: string; tenant_id?: string; role?: string }) =>
    request<AdminUser[]>(`/admin/users${qs({ ...params, ...scopeParams() })}`),
  updateUserAdmin: (
    userId: string,
    payload: {
      full_name?: string
      email?: string
      role?: string
      is_active?: boolean
      tenant_ids?: string[]
    },
  ) => request<AdminUser>(`/users/${userId}${qs(scopeParams())}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  getCompanyProfile: (tenantId: string) =>
    request<CompanyCardResponse>(`/tenants/${tenantId}/company${qs(scopeParams())}`),
  updateCompanyProfile: (tenantId: string, payload: Partial<CompanyProfile>) =>
    request<CompanyCardResponse>(`/tenants/${tenantId}/company${qs(scopeParams())}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getSummary: () => request<Summary>('/data/summary'),
  getInboxStatus: () => request<InboxStatus>('/inbox/status'),
  scanInbox: () => request<InboxScanResponse>('/inbox/scan', { method: 'POST' }),
  getDocuments: (params: {
    search?: string
    status?: string
    category?: string
    tenant_id?: string
    limit?: number
    offset?: number
  } = {}) => request<PageResponse<Document>>(`/documents${qs({ ...params, ...scopeParams() })}`),
  getDocument: (id: string) => request<Document>(`/documents/${id}${qs(scopeParams())}`),


  waitForDocumentExtraction: async (documentId: string, options?: { timeoutMs?: number; intervalMs?: number }) => {
    const timeoutMs = options?.timeoutMs ?? 600_000
    const deadline = Date.now() + timeoutMs
    let attempt = 0
    while (Date.now() < deadline) {
      try {
        return await request<Extraction>(`/documents/${documentId}/extraction${qs(scopeParams())}`)
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          await pollDelay(attempt++)
          continue
        }
        throw err
      }
    }
    throw new ApiError('Extraction not ready yet. Refresh the page in a moment.', 408)
  },
  waitForDocumentReady: async (documentId: string, options?: { timeoutMs?: number; intervalMs?: number }) => {
    const timeoutMs = options?.timeoutMs ?? 600_000
    const deadline = Date.now() + timeoutMs
    let attempt = 0
    while (Date.now() < deadline) {
      const doc = await request<Document>(`/documents/${documentId}${qs(scopeParams())}`)
      if (!DOCUMENT_PROCESSING_STATUSES.has(doc.status)) return doc
      await pollDelay(attempt++)
    }
    throw new ApiError('Document processing timed out. Refresh the page to check status.', 408)
  },
  uploadDocument: (tenantId: string, file: File, category?: string, uploadedBy?: string, createdByUserId?: string, docType?: string) => {
    const form = new FormData()
    form.append('file', file)
    form.append('uploaded_by', uploadedBy ?? getExecutorName())
    const userId = createdByUserId ?? getCurrentUser()?.id
    if (userId) form.append('created_by_user_id', userId)
    if (docType) form.append('doc_type', docType)
    return request<DocumentUploadResponse>(
      `/documents/upload${qs({ tenant_id: tenantId, category })}`,
      { method: 'POST', body: form },
    )
  },
  ingestTextDocument: (
    tenantId: string,
    filename: string,
    text: string,
    category?: string,
    docType?: string,
  ) =>
    request<DocumentUploadResponse>('/documents/ingest-text', {
      method: 'POST',
      body: JSON.stringify({
        tenant_id: tenantId,
        filename,
        text,
        category,
        doc_type: docType,
        uploaded_by: getExecutorName(),
        created_by_user_id: getCurrentUser()?.id ?? undefined,
      }),
    }),
  getDocumentExtraction: (id: string) => request<Extraction>(`/documents/${id}/extraction`),
  reextractDocument: (id: string) =>
    request<Extraction>(`/documents/${id}/reextract`, { method: 'POST' }),
  autofillDocument: (id: string, docType?: string) =>
    request<Extraction>(`/documents/${id}/autofill${qs({ doc_type: docType })}`, { method: 'POST' }),
  getDocxPreview: (documentId: string) =>
    request<{ html: string; filename: string }>(`/documents/${documentId}/docx-preview`),
  getDocumentComments: (documentId: string, params: { limit?: number; offset?: number } = {}) =>
    request<PageResponse<DocumentComment>>(`/documents/${documentId}/comments${qs(params)}`),
  createDocumentComment: (documentId: string, payload: { body: string; author?: string }) =>
    request<DocumentComment>(`/documents/${documentId}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getDocumentRelated: (documentId: string) =>
    request<{ items: RelatedDocument[] }>(`/documents/${documentId}/related`),
  getDocTypes: (category?: string) =>
    request<DocTypeDef[]>(`/doc-types${qs({ category })}`),
  getTasks: (category?: string) =>
    request<TaskCatalog>(`/tasks${qs({ category })}`),
  getDatasets: () => request<DatasetSummary[]>('/datasets'),
  getDataset: (id: string) => request<ExtractionDataset>(`/datasets/${id}`),
  computeCompleteness: (datasetId: string, fields: Record<string, unknown>) =>
    request<CompletenessReport>(`/datasets/${datasetId}/completeness`, {
      method: 'POST',
      body: JSON.stringify({ fields_json: fields }),
    }),
  previewGeneratedText: (docType: string, fields: Record<string, unknown>, tenantId?: string, templateId?: string) =>
    request<{ text: string }>('/documents/preview-text', {
      method: 'POST',
      body: JSON.stringify({
        doc_type: docType,
        fields_json: fields,
        ...(tenantId ? { tenant_id: tenantId } : {}),
        ...(templateId ? { template_id: templateId } : {}),
      }),
    }),
  previewGeneratedDocx: (
    docType: string,
    fields: Record<string, unknown>,
    tenantId?: string,
    templateId?: string,
  ) =>
    request<{ html: string; filename: string; format: string }>('/documents/preview-docx', {
      method: 'POST',
      body: JSON.stringify({
        doc_type: docType,
        fields_json: fields,
        ...(tenantId ? { tenant_id: tenantId } : {}),
        ...(templateId ? { template_id: templateId } : {}),
      }),
    }),
  getLegalTemplateDocxPreview: (templateId: string, tenantId?: string) =>
    request<{ html: string; filename: string; format: string }>(
      `/legal/templates/${templateId}/docx-preview${qs({ tenant_id: tenantId })}`,
    ),
  previewGeneratedDocxFile: async (
    docType: string,
    fields: Record<string, unknown>,
    tenantId?: string,
    templateId?: string,
    asPdf = false,
  ) => {
    const res = await fetch(`${BASE}/documents/preview-docx/file${asPdf ? '?as_pdf=true' : ''}`, {
      method: 'POST',
      headers: { Accept: '*/*', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        doc_type: docType,
        fields_json: fields,
        ...(tenantId ? { tenant_id: tenantId } : {}),
        ...(templateId ? { template_id: templateId } : {}),
      }),
    })
    if (!res.ok) {
      let detail = res.statusText
      try {
        const body = await res.json()
        detail = typeof body.detail === 'string' ? body.detail : detail
      } catch { /* ignore */ }
      throw new ApiError(detail, res.status)
    }
    return res.blob()
  },
  getNextContractId: (tenantId: string, docType?: string, documentKind?: string, parentContractNumber?: string) =>
    request<{ contract_id: string; doc_type: string | null; document_kind?: string | null; parent_contract_number?: string | null }>(
      `/tenants/${tenantId}/next-contract-id${qs({ doc_type: docType, document_kind: documentKind, parent_contract_number: parentContractNumber })}`,
    ),
  generateDocument: (payload: GenerateDocumentPayload) =>
    request<DocumentUploadResponse>('/documents/generate', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        uploaded_by: payload.uploaded_by ?? getExecutorName(),
        created_by_user_id: payload.created_by_user_id ?? getCurrentUser()?.id ?? null,
      }),
    }),
  getReviewQueue: (params: {
    category?: string
    tenant_id?: string
    limit?: number
    offset?: number
  } = {}) => request<PageResponse<ReviewQueueItem>>(`/review/queue${qs({ ...params, ...scopeParams() })}`),
  saveDocumentDraft: (
    docId: string,
    fields: Record<string, unknown>,
    options?: { actor?: string; onlyoffice_draft_id?: string | null; preserve_word?: boolean },
  ) =>
    request<SaveDocumentDraftResponse>(`/documents/${docId}/draft`, {
      method: 'POST',
      body: JSON.stringify({
        actor: options?.actor ?? getExecutorName(),
        fields_json: fields,
        onlyoffice_draft_id: options?.onlyoffice_draft_id ?? undefined,
        preserve_word: options?.preserve_word ?? false,
      }),
    }),
  reopenDocument: (docId: string, actor?: string) =>
    request<ReopenDocumentResponse>(`/documents/${docId}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ actor: actor ?? getExecutorName() }),
    }),
  replaceDocumentFile: (docId: string, file: File, uploadedBy?: string) => {
    const form = new FormData()
    form.append('file', file)
    form.append('uploaded_by', uploadedBy ?? getExecutorName())
    return request<DocumentUploadResponse>(`/documents/${docId}/replace-file`, {
      method: 'POST',
      body: form,
    })
  },
  submitReview: (docId: string, payload: ReviewActionPayload) =>
    request<{ id: string; status: string; record_id?: string | null; record_type?: string | null }>(`/review/${docId}`, {
      method: 'POST',
      body: JSON.stringify({ actor: 'reviewer', ...payload }),
    }),
  getCounterparties: (params: {
    search?: string
    tenant_id?: string
    limit?: number
    offset?: number
  } = {}) => request<PageResponse<Counterparty>>(`/counterparties${qs(params)}`),
  createCounterparty: (tenantId: string, payload: CounterpartyCreatePayload) =>
    request<CounterpartyCreateResponse>(
      `/counterparties${qs({ tenant_id: tenantId })}`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  getCounterparty: (id: string) => request<CounterpartyDetail>(`/counterparties/${id}`),
  updateCounterparty: (id: string, payload: CounterpartyCreatePayload) =>
    request<CounterpartyCreateResponse>(`/counterparties/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  backfillCounterparties: () =>
    request<Record<string, unknown>>('/counterparties/backfill', { method: 'POST' }),
  getContractPipeline: (params: {
    tenant_id?: string
    search?: string
    limit?: number
    offset?: number
  } = {}) => request<PageResponse<Record<string, unknown>>>(`/data/legal/contracts/pipeline${qs({ ...params, ...scopeParams() })}`),
  getExpiringContracts: (days = 30) => request<{ items: Array<{ id: string; contract_number: string | null; valid_until: string | null; days_left: number | null; status: string | null }> }>(`/data/legal/contracts/expiring${qs({ days })}`),
  getPendingApprovals: (tenantId?: string, role?: string) =>
    request<{ items: Array<Record<string, unknown>> }>(`/approvals/pending${qs({ tenant_id: tenantId, role })}`),
  completeApprovalTask: (taskId: string, payload: { actor?: string; action?: string; comment?: string }) =>
    request<Record<string, unknown>>(`/approvals/tasks/${taskId}`, { method: 'POST', body: JSON.stringify(payload) }),
  getApprovalSheet: (documentId: string) => request<{ entries: Array<Record<string, unknown>> }>(`/documents/${documentId}/approval-sheet`),
  runLegalRiskCheck: (documentId: string) => request<Record<string, unknown>>(`/documents/${documentId}/legal-risk-check`, { method: 'POST' }),
  convertDocumentPdf: (documentId: string) => request<{ filename: string }>(`/documents/${documentId}/convert-pdf`, { method: 'POST' }),
  getTemplateCompliance: (templateId: string) => request<Record<string, unknown>>(`/legal/templates/${templateId}/compliance`),
  patchContract: (id: string, payload: {
    paper_copy_issued?: boolean
    paper_copy_date?: string
    contract_number?: string | null
    contract_date?: string | null
    valid_from?: string | null
    valid_until?: string | null
  }) =>
    request<Record<string, unknown>>(`/data/legal/contracts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteContract: (id: string, archive = false) =>
    request<{ id: string; status: string; action: string }>(
      `/data/legal/contracts/${id}${archive ? '?archive=true' : ''}`,
      { method: 'DELETE' },
    ),
  deleteDocument: (id: string) =>
    request<{ id: string; status: string }>(`/documents/${id}`, { method: 'DELETE' }),
  deleteCounterparty: (id: string) =>
    request<{ ok: boolean; id: string }>(`/counterparties/${id}`, { method: 'DELETE' }),
  signDocument: (documentId: string, payload?: { signer?: string; comment?: string }) =>
    request<Record<string, unknown>>(`/documents/${documentId}/sign`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  getDispatchedContracts: () => request<{ items: Array<Record<string, unknown>> }>('/data/legal/contracts/dispatched'),
  dispatchContract: (contractId: string, payload: { channel?: string; recipient?: string; notes?: string }) =>
    request<Record<string, unknown>>(`/contracts/${contractId}/dispatch`, { method: 'POST', body: JSON.stringify(payload) }),
  getContractDocuments: (contractId: string) => request<{ items: Array<Record<string, unknown>> }>(`/contracts/${contractId}/documents`),
  linkContractDocument: (contractId: string, payload: { document_id: string; link_type?: string; title?: string }) =>
    request<{ id: string }>(`/contracts/${contractId}/documents`, { method: 'POST', body: JSON.stringify(payload) }),
  getContracts: (params: {
    tenant_id?: string
    search?: string
    limit?: number
    offset?: number
  } = {}) => request<PageResponse<Contract>>(`/data/legal/contracts${qs({ ...params, ...scopeParams() })}`),
  getContract: (id: string) => request<ContractDetail>(`/data/legal/contracts/${id}${qs(scopeParams())}`),
  getLegalConstructors: () =>
    request<{ items: ConstructorSummary[] }>('/legal/constructors'),
  getLegalConstructor: (id: string) => request<ConstructorSpec>(`/legal/constructors/${id}`),
  previewLegalConstructor: async (
    constructorId: string,
    payload: {
      tenant_id?: string
      template_id?: string
      answers: Record<string, unknown>
      parties_fields?: Record<string, unknown>
    },
  ) => {
    const res = await fetch(`${BASE}/legal/constructors/${constructorId}/preview`, {
      method: 'POST',
      headers: { Accept: '*/*', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      let detail = res.statusText
      try {
        const body = await res.json()
        detail = typeof body.detail === 'string' ? body.detail : detail
      } catch { /* ignore */ }
      throw new ApiError(detail, res.status)
    }
    return res.blob()
  },
  createFromLegalConstructor: (
    constructorId: string,
    payload: {
      tenant_id: string
      answers: Record<string, unknown>
      parties_fields?: Record<string, unknown>
      template_id?: string
      filename?: string
      save_as_draft?: boolean
      uploaded_by?: string
      created_by_user_id?: string | null
    },
  ) =>
    request<DocumentUploadResponse>(`/legal/constructors/${constructorId}/create`, {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        uploaded_by: payload.uploaded_by ?? getExecutorName(),
        created_by_user_id: payload.created_by_user_id ?? getCurrentUser()?.id ?? null,
      }),
    }),
  getLegalTemplates: (tenantId?: string) =>
    request<{ items: LegalTemplate[] }>(`/legal/templates${qs({ tenant_id: tenantId })}`),
  getLegalTemplate: (id: string, tenantId?: string) =>
    request<LegalTemplate>(`/legal/templates/${id}${qs({ tenant_id: tenantId })}`),
  createLegalTemplate: (tenantId: string, payload: LegalTemplatePayload) =>
    request<LegalTemplate>('/legal/templates', {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId, ...payload }),
    }),
  updateLegalTemplate: (id: string, tenantId: string, payload: Partial<LegalTemplatePayload>) =>
    request<LegalTemplate>(`/legal/templates/${id}${qs({ tenant_id: tenantId })}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteLegalTemplate: (id: string, tenantId: string) =>
    request<{ ok: boolean }>(`/legal/templates/${id}${qs({ tenant_id: tenantId })}`, { method: 'DELETE' }),
  createLegalTemplateDocx: (tenantId: string, form: FormData) => {
    form.set('tenant_id', tenantId)
    return request<LegalTemplate>('/legal/templates/docx', { method: 'POST', body: form })
  },
  createBlankLegalTemplateDocx: (
    tenantId: string,
    payload: { title: string; doc_type: string; description?: string; starter?: boolean },
  ) => {
    const form = new FormData()
    form.set('tenant_id', tenantId)
    form.set('title', payload.title)
    form.set('doc_type', payload.doc_type)
    if (payload.description) form.set('description', payload.description)
    form.set('starter', String(payload.starter !== false))
    return request<LegalTemplate>('/legal/templates/docx/blank', { method: 'POST', body: form })
  },
  getLegalTemplateDocxAnalysis: (templateId: string, tenantId: string) =>
    request<{
      placeholders: string[]
      compliance: {
        score_pct: number
        covered_fields: number
        total_fields: number
        missing_fields: string[]
        recommended_covered?: number
        recommended_total?: number
        is_compliant?: boolean
      }
      updated_at?: string | null
    }>(`/legal/templates/${templateId}/docx-analysis${qs({ tenant_id: tenantId })}`),
  scanTemplatePlaceholders: (templateId: string, tenantId: string, useLlm = true) =>
    request<{
      suggestions: Array<{
        path: string
        label: string
        key: string
        find: string
        resolved_find: string
        context: string
        status: 'match' | 'missing_text' | 'already' | 'invalid'
        source: string
        confidence: number
      }>
      missing_fields: Array<{ path: string; label: string; key: string; placeholder: string }>
      existing_placeholders: string[]
      compliance: {
        score_pct: number
        missing_fields: string[]
      }
      scan: { rules_count: number; llm_count: number; total: number; matched: number; used_llm: boolean }
    }>(`/legal/templates/${templateId}/placeholders/scan${qs({ tenant_id: tenantId, use_llm: useLlm })}`),
  applyTemplatePlaceholders: (
    templateId: string,
    tenantId: string,
    payload: {
      mode?: 'highlight' | 'paths' | 'missing' | 'missing_all' | 'auto' | 'apply_replacements' | 'scan' | 'normalize_keys'
      paths?: string[]
      replacements?: { path: string; find: string }[]
      texts?: string[]
      highlight_existing?: boolean
      replace_blanks?: boolean
      use_llm?: boolean
    },
  ) =>
    request<{
      template: LegalTemplate
      report: {
        mode: string
        inserted: string[]
        highlighted: string[]
        highlighted_texts?: string[]
        skipped: string[]
        replaced?: string[]
        replacements?: { path: string; find: string }[]
        scan?: { rules_count: number; llm_count: number; total: number; used_llm: boolean }
        requested_paths?: string[]
      }
      changed: boolean
    }>(`/legal/templates/${templateId}/placeholders/apply${qs({ tenant_id: tenantId })}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  uploadLegalTemplateDocx: (id: string, tenantId: string, file: File) => {
    const form = new FormData()
    form.set('tenant_id', tenantId)
    form.append('file', file)
    return request<LegalTemplate>(`/legal/templates/${id}/docx`, { method: 'POST', body: form })
  },
  getLegalTemplateDocxUrl: (id: string, tenantId?: string) =>
    `${BASE}/legal/templates/${id}/docx${qs({ tenant_id: tenantId })}`,
  getOnlyOfficeStatus: () =>
    request<{ enabled: boolean; documentServerUrl: string | null }>('/onlyoffice/status'),
  getLegalTemplateOnlyOfficeConfig: (templateId: string, tenantId: string, userName?: string) =>
    request<{ documentServerUrl: string; config: Record<string, unknown> }>(
      `/legal/templates/${templateId}/onlyoffice-config${qs({
        tenant_id: tenantId,
        user_name: userName ?? getExecutorName(),
      })}`,
    ),
  createOnlyOfficeDraft: (payload: {
    tenant_id: string
    doc_type: string
    template_id: string
    fields_json?: Record<string, unknown>
  }) =>
    request<{ draftId: string; contentKey: string; filename: string }>('/documents/onlyoffice-draft', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getOnlyOfficeDraftConfig: (draftId: string, options?: { userName?: string; userId?: string }) =>
    request<{ documentServerUrl: string; config: Record<string, unknown> }>(
      `/documents/onlyoffice-draft/${draftId}/onlyoffice-config${qs({
        user_name: options?.userName ?? getExecutorName(),
        user_id: options?.userId ?? getExecutorUserId(),
      })}`,
    ),
  createOnlyOfficeDraftForDocument: (
    documentId: string,
    fieldsJson?: Record<string, unknown>,
  ) =>
    request<{ draftId: string; contentKey: string; filename: string }>('/documents/onlyoffice-draft', {
      method: 'POST',
      body: JSON.stringify({ document_id: documentId, fields_json: fieldsJson ?? {} }),
    }),
  syncFieldsFromWord: (documentId: string) =>
    request<SaveDocumentDraftResponse>(`/documents/${documentId}/sync-fields-from-word`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  refreshDocumentDocx: (documentId: string, fieldsJson?: Record<string, unknown>) =>
    request<{ contentKey: string; checksum: string; filename: string }>(
      `/documents/${documentId}/refresh-docx`,
      {
        method: 'POST',
        body: JSON.stringify(fieldsJson ? { fields_json: fieldsJson } : {}),
      },
    ),
  getDocumentOnlyOfficeConfig: (
    documentId: string,
    options?: { userName?: string; userId?: string; mode?: 'edit' | 'view' },
  ) =>
    request<{ documentServerUrl: string; config: Record<string, unknown> }>(
      `/documents/${documentId}/onlyoffice-config${qs({
        user_name: options?.userName ?? getExecutorName(),
        user_id: options?.userId ?? getExecutorUserId(),
        mode: options?.mode,
      })}`,
    ),
  getAuditEvents: (params: {
    entity_type?: string
    entity_id?: string
    action?: string
    limit?: number
    offset?: number
  } = {}) => request<PageResponse<AuditEvent>>(`/audit/events${qs(params)}`),
}

export { ApiError }
