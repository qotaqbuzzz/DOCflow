export interface PageResponse<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface Tenant {
  id: string
  bin: string
  name: string
  industry: string | null
  allow_cloud_llm: boolean
  created_at: string
}

export interface CompanyProfile {
  legal_name: string | null
  short_name: string | null
  bin: string | null
  iin: string | null
  kbe: string | null
  entity_type: string | null
  industry: string | null
  country: string | null
  legal_address: string | null
  actual_address: string | null
  contact_email: string | null
  contact_phone: string | null
  website: string | null
  director_name: string | null
  director_basis: string | null
  accountant_name: string | null
  bank_name: string | null
  bank_account: string | null
  bic: string | null
  swift: string | null
  notes: string | null
}

export interface CompanyCardResponse {
  tenant_id: string
  tenant_name: string
  bin: string
  profile: CompanyProfile
  updated_at: string
}

export interface User {
  id: string
  tenant_id: string
  full_name: string
  email: string | null
  role: string
  is_active: boolean
  created_at: string
  tenant_ids?: string[] | null
}

export interface AdminUser extends User {
  tenant_name: string | null
  role_label: string
  tenant_names: string[]
  access_summary: string
  sees_own_documents_only: boolean
  sees_all_company_documents: boolean
}

export interface DocumentFileMeta {
  document_id?: string
  file_url?: string | null
  local_path?: string | null
  has_final_pdf?: boolean
  final_pdf_url?: string | null
  final_pdf_filename?: string | null
  final_pdf_generated_at?: string | null
}

export interface Document extends DocumentFileMeta {
  id: string
  tenant_id: string
  filename: string
  mime_type: string
  category: string | null
  status: string
  page_count: number
  confidence?: number | null
  classification_confidence?: number | null
  language?: string | null
  created_at: string
  created_by?: string | null
  updated_at?: string
  checksum?: string
}

export interface Extraction {
  id: string
  document_id: string
  category: string
  fields_json: Record<string, unknown>
  confidence_json: Record<string, number>
  validation_errors: Array<Record<string, unknown>>
  is_approved: boolean
  ocr_text: string | null
  dataset_id?: string | null
}

export interface DocumentComment {
  id: string
  document_id: string
  tenant_id: string
  author: string
  body: string
  created_at: string
}

export interface RelatedDocument {
  document_id: string
  relation: 'parent' | 'child' | 'linked'
  relation_label: string
  document_kind: string
  document_kind_label: string
  title: string
  contract_number: string | null
  filename: string
  status: string
}

export interface CompletenessReport {
  dataset_id: string
  required_total: number
  required_present: number
  recommended_total: number
  recommended_present: number
  score_pct: number
  required_score_pct: number
  recommended_score_pct: number
  missing_required: Array<{
    path: string
    label: string
    section: string
    section_title?: string
  }>
  missing_recommended: Array<{
    path: string
    label: string
    section: string
    section_title?: string
  }>
  present_by_section: Record<string, { title?: string; present: number; total: number }>
  is_complete: boolean
  role?: string
  legal_name?: string
}

export interface ReviewQueueItem {
  document: Document
  extraction: Extraction
  completeness: CompletenessReport | null
  party_completeness: CompletenessReport[] | null
}

export interface Counterparty {
  id: string
  tenant_id: string
  legal_name: string
  bin: string | null
  country: string | null
  contact_email: string | null
  bank_account: string | null
  signatory_name?: string | null
  source_count: number
  updated_at: string | null
}

export interface CounterpartyDetail extends Counterparty {
  short_name: string | null
  entity_type: string | null
  iin: string | null
  contact_phone: string | null
  legal_address: string | null
  bank_name: string | null
  swift: string | null
  vendor_number: string | null
  fields_json: Record<string, unknown> | null
  sources: Array<{
    id: string
    document_id: string | null
    extraction_id: string | null
    source_category: string
    source_role: string | null
    observed_at: string
  }>
  linked_contracts: Array<{
    contract_id: string
    contract_number: string | null
    role: string
  }>
}

export interface Contract {
  id: string
  contract_number: string | null
  contract_date: string | null
  operation_type: string | null
  contract_subtype: string | null
  tender_number: string | null
  seller: string | null
  buyer: string | null
  commodity_group: string | null
  total_amount: number | null
  currency: string | null
  incoterms: string | null
  payment_method: string | null
  valid_from: string | null
  valid_until: string | null
  status: string | null
  line_count: number
  created_at: string
  file_url?: string | null
  document_id?: string
  filename?: string
  mime_type?: string
}

export interface ContractDetail extends Contract {
  extraction_id: string
  doc_type?: string | null
  admin: Record<string, unknown> | null
  financial: Record<string, unknown> | null
  lifecycle: Record<string, unknown> | null
  legal_compliance: Record<string, unknown> | null
  completeness: CompletenessReport
  parties: Array<Record<string, unknown>>
  lines: Array<Record<string, unknown>>
  deadlines: Array<Record<string, unknown>>
  conditions: Array<Record<string, unknown>>
  payment_terms: Array<Record<string, unknown>>
}

export interface AuditEvent {
  id: string
  entity_type: string
  entity_id: string
  actor: string | null
  action: string
  diff_json: Record<string, unknown> | null
  created_at: string
}

export interface Summary {
  database: string
  tenants: number
  documents: number
  extractions: number
  audit_events: number
  counterparties: number
  records: {
    accounting: number
    bank: number
    legal: number
    hr: number
  }
}

export interface InboxStatus {
  inbox_dir: string
  pending_count: number
  pending_files: string[]
  processed_dir: string
  failed_dir: string
  supported_extensions: string[]
  tenant_subfolders: string
}

export interface ReviewActionPayload {
  action: 'approve' | 'reject' | 'reclassify' | 'edit'
  actor?: string
  fields_json?: Record<string, unknown>
  new_category?: string
  reason?: string
}

export interface SaveDocumentDraftResponse {
  document_id: string
  status: string
  extraction_id: string
  fields_json: Record<string, unknown>
  contract_id?: string | null
  contract_status?: string | null
}

export interface ReopenDocumentResponse {
  document_id: string
  status: string
  extraction_id?: string | null
  contract_id?: string | null
  contract_status?: string | null
}

export interface DocumentUploadResponse {
  id: string
  filename: string
  status: string
  message?: string
}

export interface CounterpartyCreatePayload {
  legal_name: string
  bin?: string | null
  country?: string | null
  entity_type?: string | null
  contact_email?: string | null
  contact_phone?: string | null
  legal_address?: string | null
  bank_account?: string | null
  bank_name?: string | null
  signatory_name?: string | null
}

export interface CounterpartyCreateResponse {
  id: string
  tenant_id: string
  legal_name: string | null
  bin: string | null
  country: string | null
  contact_email: string | null
  entity_type: string | null
}

export interface InboxScanResponse {
  scanned: number
  results: Array<Record<string, unknown>>
}

export interface DatasetFieldDef {
  path: string
  label: string
  type: string
  priority: 'required' | 'recommended' | 'optional'
  /** Explicit docxtpl key, e.g. ОПФ_продавца */
  placeholder?: string
  placeholder_alternates?: string[]
  alternates?: string[]
  options?: Array<{ value: string; label: string }>
}

export interface WizardTask {
  id: string
  label_ru: string
  label_en: string
  icon?: string
  category?: string
  doc_types?: string[]
  default_doc_type?: string
  default_format?: string
  action?: string
  description_ru?: string
}

export interface WizardOutputFormat {
  id: string
  label_ru: string
  label_en: string
  description_ru?: string
}

export interface TaskCatalog {
  version: number
  tasks: WizardTask[]
  output_formats: WizardOutputFormat[]
}

export interface DatasetSection {
  id: string
  title: string
  fields: DatasetFieldDef[]
}

export interface ExtractionDataset {
  dataset_id: string
  category: string
  version: number
  title: string
  description?: string
  sections: DatasetSection[]
}

export interface DatasetSummary {
  dataset_id: string
  category: string | null
  title: string
  version: number
  section_count: number
  field_count: number
}

export interface DocTypeDef {
  doc_type: string
  category: string
  label: string
  dataset_id: string | null
}

export interface LegalTemplate {
  id: string
  title: string
  description?: string | null
  doc_type: string
  dataset_id: string | null
  body_template: string
  template_format?: 'text' | 'docx'
  docx_filename?: string | null
  is_builtin: boolean
  tenant_id: string | null
  created_at: string | null
  updated_at: string | null
}

export interface LegalTemplatePayload {
  title: string
  doc_type: string
  body_template?: string
  template_format?: 'text' | 'docx'
  description?: string | null
  dataset_id?: string | null
}

export interface GenerateDocumentPayload {
  tenant_id: string
  doc_type: string
  fields_json: Record<string, unknown>
  filename?: string | null
  task_id?: string | null
  output_format?: string | null
  template_id?: string | null
  uploaded_by?: string | null
  onlyoffice_draft_id?: string | null
  created_by_user_id?: string | null
  save_as_draft?: boolean
}
