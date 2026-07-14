import { getAuthToken } from '@/lib/auth'

const STORAGE_KEY = 'erp.userId'
const LEGACY_NAME_KEY = 'erp.executorName'

export interface CurrentUser {
  id: string
  full_name: string
  role: string
}

let currentUser: CurrentUser | null = null

export function getStoredUserId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)?.trim() || null
  } catch {
    return null
  }
}

export function setStoredUserId(id: string | null): void {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

export function setCurrentUser(user: CurrentUser | null): void {
  currentUser = user
  if (user) {
    setStoredUserId(user.id)
    try {
      localStorage.setItem(LEGACY_NAME_KEY, user.full_name)
    } catch {
      // ignore
    }
  }
}

export function getCurrentUser(): CurrentUser | null {
  return currentUser
}

export function getExecutorName(): string {
  if (currentUser?.full_name) return currentUser.full_name
  try {
    return localStorage.getItem(LEGACY_NAME_KEY)?.trim() || 'Пользователь'
  } catch {
    return 'Пользователь'
  }
}

export function getExecutorUserId(): string | undefined {
  return currentUser?.id
}

export function scopeParams(): { scope_user_id?: string; scope_role?: string } {
  if (getAuthToken()) return {}
  const user = getCurrentUser()
  if (!user) return {}
  return { scope_user_id: user.id, scope_role: user.role }
}

/** @deprecated use setCurrentUser via UserContext */
export function setExecutorName(name: string): void {
  try {
    localStorage.setItem(LEGACY_NAME_KEY, name.trim())
  } catch {
    // ignore
  }
}

// Keep in sync with: src/services/user_roles.py → ROLE_LABELS_RU
export const USER_ROLE_LABELS: Record<string, string> = {
  manager: 'Менеджер',
  senior_manager: 'Ст. менеджер',
  accountant: 'Бухгалтер',
  chief_accountant: 'Главный бухгалтер',
  lawyer: 'Юрист',
  finance: 'Финансы',
  director: 'Директор',
  project_manager: 'Проджект-менеджер',
  administrator: 'Администратор',
}

const APPROVAL_ROLES = new Set(['lawyer', 'finance', 'director'])

export function userRoleLabel(role: string): string {
  return USER_ROLE_LABELS[role] ?? role
}

export function canManageUsers(role?: string | null): boolean {
  return role === 'administrator'
}

export function canManageLegalTemplates(role?: string | null): boolean {
  return !!role && (role === 'lawyer' || role === 'administrator')
}



const TENANT_WIDE_ROLES = new Set([
  'senior_manager',
  'chief_accountant',
  'lawyer',
  'finance',
  'director',
  'project_manager',
  'administrator',
])

const CONTRACT_EDITABLE_STATUSES = new Set(['draft', 'needs_review', 'rejected'])
const CONTRACT_DELETABLE_STATUSES = new Set(['draft', 'rejected'])
const DOCUMENT_DELETABLE_STATUSES = new Set([
  'uploaded',
  'processing',
  'classifying',
  'extracting',
  'validating',
  'needs_review',
  'draft',
  'pending_approval',
  'loaded',
  'rejected',
])

export function isContractDraftStatus(status?: string | null): boolean {
  return CONTRACT_EDITABLE_STATUSES.has((status ?? '').toLowerCase())
}

export function buildContractWorkspaceUrl(contractId: string, edit = false): string {
  return `/contracts/${contractId}${edit ? '?edit=1' : ''}`
}

export function buildContractDraftEditUrl(
  documentId?: string | null,
  contractId?: string | null,
): string | null {
  if (contractId) return buildContractWorkspaceUrl(contractId, true)
  if (!documentId) return null
  return `/documents/${documentId}?edit=1`
}

export function canEditContractDraft(
  status?: string | null,
  role?: string | null,
  documentId?: string | null,
): boolean {
  return Boolean(documentId) && isContractDraftStatus(status) && canEditContract(status, role)
}

export function canEditContract(status?: string | null, role?: string | null): boolean {
  if (!role) return false
  const s = (status ?? '').toLowerCase()
  if (role === 'administrator' || role === 'lawyer') return true
  if (TENANT_WIDE_ROLES.has(role)) return CONTRACT_EDITABLE_STATUSES.has(s) || s === 'active'
  if (role === 'manager' || role === 'accountant') return CONTRACT_EDITABLE_STATUSES.has(s)
  return false
}

export function canDeleteContract(status?: string | null, role?: string | null): boolean {
  if (!role || !['lawyer', 'administrator'].includes(role)) return false
  return CONTRACT_DELETABLE_STATUSES.has((status ?? '').toLowerCase())
}

export function canArchiveContract(status?: string | null, role?: string | null): boolean {
  if (!role || !['lawyer', 'administrator'].includes(role)) return false
  const s = (status ?? '').toLowerCase()
  return s === 'active' || s === 'approved' || s === 'expired'
}

export function canDeleteDocument(status?: string | null, role?: string | null): boolean {
  if (!role || !['lawyer', 'administrator'].includes(role)) return false
  return DOCUMENT_DELETABLE_STATUSES.has((status ?? '').toLowerCase())
}

export function canSignDocument(status?: string | null, role?: string | null): boolean {
  if (!role) return false
  const s = (status ?? '').toLowerCase()
  return ['lawyer', 'administrator', 'director'].includes(role) && (s === 'approved' || s === 'pending_approval')
}

export function canManageCounterparty(role?: string | null): boolean {
  return !!role && (TENANT_WIDE_ROLES.has(role) || role === 'manager')
}

export function canEditCompanyProfile(role?: string | null): boolean {
  return !!role && ['administrator', 'chief_accountant', 'director'].includes(role)
}

export function participatesInApproval(role?: string | null): boolean {
  return !!role && APPROVAL_ROLES.has(role)
}

export const ASSIGNABLE_ROLES = Object.keys(USER_ROLE_LABELS)

// Keep in sync with: src/services/user_access.py → ROLE_ACCESS_DESCRIPTIONS
export const ROLE_ACCESS_DESCRIPTIONS: Record<string, string> = {
  manager: 'Только свои договоры в назначенных компаниях',
  accountant: 'Только свои договоры в назначенных компаниях',
  senior_manager: 'Все договоры своей компании',
  chief_accountant: 'Все договоры своей компании; редактирование карточки компании',
  lawyer: 'Все договоры своей компании; согласование и шаблоны договоров',
  finance: 'Все договоры своей компании; участие в согласовании',
  director: 'Все договоры своей компании; согласование и карточка компании',
  project_manager: 'Все договоры в назначенных компаниях (доступ задаёт администратор)',
  administrator: 'Полный доступ: все компании, пользователи, настройки и шаблоны',
}

export function roleAccessDescription(role: string): string {
  return ROLE_ACCESS_DESCRIPTIONS[role] ?? 'Доступ не определён'
}
