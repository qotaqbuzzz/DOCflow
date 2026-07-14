import type { LucideIcon } from 'lucide-react'
import { LayoutTemplate, Scale, Building2, Users } from 'lucide-react'

export interface DocumentCategoryDef {
  id: string
  label: string
  subtitle: string
  path: string
}

/** Legacy export for forms that still reference legal category metadata. */
export const documentCategories: DocumentCategoryDef[] = [
  { id: 'legal', label: 'Договоры', subtitle: 'Договоры поставки, услуг и аренды', path: '/contracts' },
]

export type ContractCreateMode = 'template' | 'upload' | 'text' | 'construct'

export type CreateWizardStep =
  | 'method'
  | 'type'
  | 'templates'
  | 'confirm'
  | 'upload'
  | 'text'
  | 'editor'
  | 'questionnaire'
  | 'parties'
  | 'construct_confirm'

export function categoryFromPath(pathname: string): string | undefined {
  if (pathname === '/contracts' || pathname.startsWith('/contracts/')) return 'legal'
  if (pathname.startsWith('/documents/')) return 'legal'
  if (pathname.startsWith('/counterparties')) return 'legal'
  if (pathname.startsWith('/legal/')) return 'legal'
  return undefined
}

export function buildCreateContractUrl(options?: {
  mode?: ContractCreateMode
  step?: CreateWizardStep
  templateId?: string
  docType?: string
  constructorId?: string
}): string {
  const params = new URLSearchParams()
  if (options?.step) params.set('step', options.step)
  if (options?.mode) params.set('mode', options.mode)
  if (options?.templateId) params.set('template_id', options.templateId)
  if (options?.docType) params.set('doc_type', options.docType)
  if (options?.constructorId) params.set('constructor_id', options.constructorId)
  const query = params.toString()
  return `/contracts/new${query ? `?${query}` : ''}`
}



/** @deprecated Use buildCreateContractUrl */
export function buildCreateDocumentUrl(options?: { category?: string; mode?: ContractCreateMode }) {
  void options?.category
  return buildCreateContractUrl({
    step: 'method',
    mode: options?.mode,
  })
}

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const navGroups: NavGroup[] = [
  {
    label: 'Договоры',
    items: [
      { to: '/contracts', label: 'Реестр договоров', icon: Scale, end: true },
      { to: '/legal/templates', label: 'Шаблоны договоров', icon: LayoutTemplate },
      { to: '/counterparties', label: 'Контрагенты', icon: Users, end: true },
    ],
  },
  {
    label: 'Организация',
    items: [{ to: '/company', label: 'Наша компания', icon: Building2 }],
  },
]

export interface RouteMeta {
  title: string
  subtitle?: string
  breadcrumbs?: { label: string; to?: string }[]
}

const routeMeta: Record<string, RouteMeta> = {
  '/contracts': { title: 'Договоры', subtitle: 'Реестр и договоры в работе' },
  '/contracts/new': {
    title: 'Создать договор',
    subtitle: 'Шаблон, конструктор, загрузка или вставка текста',
    breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'Новый договор' }],
  },
  '/contracts/expiring': {
    title: 'Договоры на завершении',
    subtitle: 'Истекающие договоры',
    breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'На завершении' }],
  },
  '/legal/templates': {
    title: 'Шаблоны договоров',
    subtitle: 'Конструктор юридических шаблонов',
    breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'Шаблоны' }],
  },
  '/counterparties': {
    title: 'Контрагенты',
    subtitle: 'Реестр контрагентов',
    breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'Контрагенты' }],
  },
  '/company': {
    title: 'Наша компания',
    subtitle: 'Реквизиты и контакты организации',
    breadcrumbs: [{ label: 'Организация' }, { label: 'Наша компания' }],
  },
  '/admin/users': {
    title: 'Доступ пользователей',
    subtitle: 'Роли, компании и права доступа',
    breadcrumbs: [{ label: 'Администрирование' }, { label: 'Доступ пользователей' }],
  },
  '/admin/organizations': {
    title: 'Организации',
    subtitle: 'Регистрация и список компаний',
    breadcrumbs: [{ label: 'Администрирование' }, { label: 'Организации' }],
  },
}

export function getRouteMeta(pathname: string): RouteMeta {
  if (routeMeta[pathname]) return routeMeta[pathname]

  if (pathname.startsWith('/documents/')) {
    return {
      title: 'Проверка договора',
      subtitle: 'Извлечённые поля и комментарии',
      breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'Проверка' }],
    }
  }

  if (pathname.startsWith('/counterparties/')) {
    return {
      title: 'Контрагент',
      subtitle: 'Карточка контрагента',
      breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'Контрагенты', to: '/counterparties' }, { label: 'Карточка' }],
    }
  }

  if (pathname.startsWith('/contracts/') && pathname !== '/contracts/new' && pathname !== '/contracts/expiring') {
    return {
      title: 'Договор',
      subtitle: 'Карточка договора с вкладками',
      breadcrumbs: [{ label: 'Договоры', to: '/contracts' }, { label: 'Карточка' }],
    }
  }

  return { title: 'Договоры' }
}
