import type { DatasetFieldDef } from '@/lib/types'

export type SelectOption = { value: string; label: string }

export const CURRENCY_OPTIONS: SelectOption[] = [
  { value: 'KZT', label: 'KZT — Тенге' },
  { value: 'USD', label: 'USD — Доллар США' },
  { value: 'EUR', label: 'EUR — Евро' },
  { value: 'RUB', label: 'RUB — Российский рубль' },
  { value: 'CNY', label: 'CNY — Юань' },
]

export const VAT_OPTIONS: SelectOption[] = [
  { value: '0', label: '0%' },
  { value: '12', label: '12%' },
  { value: '16', label: '16%' },
  { value: '20', label: '20%' },
]

export const DOCUMENT_KIND_OPTIONS: SelectOption[] = [
  { value: 'main_contract', label: 'Основной договор' },
  { value: 'supplemental_agreement', label: 'Дополнительное соглашение' },
  { value: 'appendix', label: 'Приложение' },
  { value: 'specification', label: 'Спецификация' },
  { value: 'amendment', label: 'Изменение условий' },
  { value: 'protocol', label: 'Протокол согласования' },
]

export const CONTRACT_TEMPLATE_OPTIONS: SelectOption[] = [
  { value: 'supply_contract', label: 'Договор поставки' },
  { value: 'service_contract', label: 'Договор услуг' },
  { value: 'lease_contract', label: 'Договор аренды' },
  { value: 'framework_agreement', label: 'Рамочный договор' },
  { value: 'work_contract', label: 'Договор подряда' },
  { value: 'agency_agreement', label: 'Агентский договор' },
]

export const LEGAL_CONTRACT_DOC_TYPES = new Set(CONTRACT_TEMPLATE_OPTIONS.map((o) => o.value))

export function contractDocTypeLabel(docType: string): string {
  return CONTRACT_TEMPLATE_OPTIONS.find((o) => o.value === docType)?.label ?? docType.replace(/_/g, ' ')
}


/** Map «Тип договора» field value or label to internal doc_type. */
export function resolveContractDocType(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  const value = raw.trim()
  const byValue = CONTRACT_TEMPLATE_OPTIONS.find((o) => o.value === value)
  if (byValue) return byValue.value
  const byLabel = CONTRACT_TEMPLATE_OPTIONS.find((o) => o.label === value)
  if (byLabel) return byLabel.value
  const slug = value.toLowerCase().replace(/[\s-]+/g, '_')
  const bySlug = CONTRACT_TEMPLATE_OPTIONS.find((o) => o.value === slug)
  if (bySlug) return bySlug.value
  const subtypeMap: Record<string, string> = {
    supply: 'supply_contract',
    service: 'service_contract',
    lease: 'lease_contract',
  }
  if (subtypeMap[slug]) return subtypeMap[slug]
  return value
}

/** @deprecated use CONTRACT_TEMPLATE_OPTIONS */
export const DOCUMENT_TYPE_OPTIONS = CONTRACT_TEMPLATE_OPTIONS

export const CONTRACT_CATEGORY_OPTIONS: SelectOption[] = [
  { value: 'procurement', label: 'Закупки' },
  { value: 'sales', label: 'Продажи' },
  { value: 'services', label: 'Услуги' },
  { value: 'lease', label: 'Аренда' },
  { value: 'logistics', label: 'Логистика' },
  { value: 'it', label: 'IT и ПО' },
]

export const OPERATION_TYPE_OPTIONS: SelectOption[] = [
  { value: 'purchase', label: 'Закупка' },
  { value: 'sales', label: 'Продажа' },
  { value: 'import', label: 'Импорт' },
  { value: 'export', label: 'Экспорт' },
]

export const COMMODITY_GROUP_OPTIONS: SelectOption[] = [
  { value: 'equipment', label: 'Оборудование' },
  { value: 'materials', label: 'Материалы и сырьё' },
  { value: 'goods', label: 'Товары народного потребления' },
  { value: 'services', label: 'Услуги' },
  { value: 'software', label: 'ПО и лицензии' },
  { value: 'construction', label: 'Строительство' },
]

export const COUNTRY_OPTIONS: SelectOption[] = [
  { value: 'KZ', label: 'Казахстан' },
  { value: 'RU', label: 'Россия' },
  { value: 'CN', label: 'Китай' },
  { value: 'TR', label: 'Турция' },
  { value: 'US', label: 'США' },
  { value: 'DE', label: 'Германия' },
  { value: 'AE', label: 'ОАЭ' },
]

/** Организационно-правовые формы (Казахстан и типовые контрагенты). */
export const ENTITY_TYPE_OPTIONS: SelectOption[] = [
  { value: 'TOO', label: 'ТОО — товарищество с ограниченной ответственностью' },
  { value: 'AO', label: 'АО — акционерное общество' },
  { value: 'PT', label: 'ПТ — полное товарищество' },
  { value: 'KT', label: 'КТ — командитное товарищество' },
  { value: 'PK', label: 'ПК — производственный кооператив' },
  { value: 'GP', label: 'ГП — государственное предприятие' },
  { value: 'GU', label: 'ГУ — государственное учреждение' },
  { value: 'foreign_branch', label: 'Филиал / представительство иностранной организации' },
  { value: 'IE', label: 'ИП — индивидуальный предприниматель' },
  { value: 'foreign', label: 'Иностранная организация' },
  { value: 'other', label: 'Другое' },
]

/** Старые коды и текстовые варианты → актуальное значение списка. */
const ENTITY_TYPE_LEGACY_ALIASES: Record<string, string> = {
  LLP: 'TOO',
  JSC: 'AO',
  DMCC: 'foreign',
  ТОО: 'TOO',
  АО: 'AO',
  ПТ: 'PT',
  КТ: 'KT',
  ПК: 'PK',
  ГП: 'GP',
  ГУ: 'GU',
  ИП: 'IE',
}

/** Match stored value or Russian label to a select option value. */
export function normalizeSelectValue(value: string | null | undefined, options: SelectOption[]): string {
  if (!value?.trim()) return ''
  const trimmed = value.trim()
  if (options.some((o) => o.value === trimmed)) return trimmed
  const byLabel = options.find(
    (o) => o.label === trimmed || o.label.toLowerCase() === trimmed.toLowerCase(),
  )
  return byLabel?.value ?? trimmed
}

/** Human-readable label for a stored select value or legacy label text. */
export function selectOptionLabel(value: string | null | undefined, options: SelectOption[]): string {
  if (!value?.trim()) return ''
  const trimmed = value.trim()
  const byValue = options.find((o) => o.value === trimmed)
  if (byValue) return byValue.label
  const byLabel = options.find((o) => o.label === trimmed)
  if (byLabel) return byLabel.label
  return trimmed
}

export function countryDisplayLabel(value: string | null | undefined): string {
  return selectOptionLabel(value, COUNTRY_OPTIONS)
}

export function normalizeEntityTypeValue(value: string | null | undefined): string {
  if (!value?.trim()) return ''
  const trimmed = value.trim()
  const alias = ENTITY_TYPE_LEGACY_ALIASES[trimmed] ?? ENTITY_TYPE_LEGACY_ALIASES[trimmed.toUpperCase()]
  if (alias) return alias
  return normalizeSelectValue(trimmed, ENTITY_TYPE_OPTIONS)
}

export function entityTypeDisplayLabel(value: string | null | undefined): string {
  if (!value?.trim()) return ''
  const normalized = normalizeEntityTypeValue(value)
  return selectOptionLabel(normalized, ENTITY_TYPE_OPTIONS) || value.trim()
}

export const AUTHORITY_REFERENCE_OPTIONS: SelectOption[] = [
  { value: 'charter', label: 'Устав' },
  { value: 'power_of_attorney', label: 'Доверенность' },
  { value: 'order', label: 'Приказ' },
  { value: 'regulation', label: 'Положение' },
]

export const INCOTERMS_OPTIONS: SelectOption[] = [
  { value: 'EXW', label: 'EXW' }, { value: 'FCA', label: 'FCA' }, { value: 'CPT', label: 'CPT' },
  { value: 'CIP', label: 'CIP' }, { value: 'DAP', label: 'DAP' }, { value: 'DPU', label: 'DPU' },
  { value: 'DDP', label: 'DDP' }, { value: 'FAS', label: 'FAS' }, { value: 'FOB', label: 'FOB' },
  { value: 'CFR', label: 'CFR' }, { value: 'CIF', label: 'CIF' },
]

export const PAYMENT_METHOD_OPTIONS: SelectOption[] = [
  { value: 'bank_transfer', label: 'Безналичный перевод' },
  { value: 'prepayment', label: 'Предоплата' },
  { value: 'postpayment', label: 'Постоплата' },
  { value: 'installment', label: 'Рассрочка' },
  { value: 'letter_of_credit', label: 'Аккредитив' },
  { value: 'cash', label: 'Наличные' },
]

export const GOVERNING_LAW_OPTIONS: SelectOption[] = [
  { value: 'kz', label: 'Законодательство РК' },
  { value: 'ru', label: 'Законодательство РФ' },
  { value: 'other', label: 'Иное' },
]

export const DISPUTE_JURISDICTION_OPTIONS: SelectOption[] = [
  { value: 'defendant_court', label: 'Суд по месту ответчика' },
  { value: 'astana_arbitration', label: 'МКАС при ТПП РК' },
  { value: 'almaty_court', label: 'Спец. межрайонный суд (Алматы)' },
  { value: 'negotiation', label: 'Досудебное урегулирование' },
]

export const MEDIA_TYPE_OPTIONS: SelectOption[] = [
  { value: 'paper', label: 'Бумажный' },
  { value: 'electronic', label: 'Электронный' },
]

export const REGISTRATION_JOURNAL_OPTIONS: SelectOption[] = [
  { value: 'contracts', label: 'Журнал договоров' },
  { value: 'incoming', label: 'Журнал входящих' },
  { value: 'outgoing', label: 'Журнал исходящих' },
]

export const DEPARTMENT_OPTIONS: SelectOption[] = [
  { value: 'legal', label: 'Юридический отдел' },
  { value: 'finance', label: 'Финансовый отдел' },
  { value: 'procurement', label: 'Отдел закупок' },
  { value: 'sales', label: 'Отдел продаж' },
  { value: 'hr', label: 'HR' },
  { value: 'it', label: 'IT' },
]

export const CONTRACT_TYPE_OPTIONS: SelectOption[] = [
  { value: 'indefinite', label: 'Бессрочный' },
  { value: 'fixed_term', label: 'Срочный' },
  { value: 'part_time', label: 'Неполный день' },
]

export const LANGUAGE_OPTIONS: SelectOption[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'kk', label: 'Казахский' },
  { value: 'en', label: 'Английский' },
]

export const RENEWAL_TERMS_OPTIONS: SelectOption[] = [
  { value: 'auto', label: 'Автоматическая пролонгация' },
  { value: 'by_agreement', label: 'По соглашению сторон' },
  { value: 'none', label: 'Без пролонгации' },
]

const PATH_RULES: Array<{ test: (path: string) => boolean; options: SelectOption[] }> = [
  { test: (p) => p.endsWith('.document_kind'), options: DOCUMENT_KIND_OPTIONS },
  { test: (p) => p === 'doc_type' || p.endsWith('.document_type'), options: CONTRACT_TEMPLATE_OPTIONS },
  { test: (p) => p === 'admin.category', options: CONTRACT_CATEGORY_OPTIONS },
  { test: (p) => p === 'operation_type', options: OPERATION_TYPE_OPTIONS },
  { test: (p) => p === 'commodity_group', options: COMMODITY_GROUP_OPTIONS },
  { test: (p) => p.endsWith('.country'), options: COUNTRY_OPTIONS },
  { test: (p) => p.endsWith('.entity_type'), options: ENTITY_TYPE_OPTIONS },
  { test: (p) => p.endsWith('.authority_reference'), options: AUTHORITY_REFERENCE_OPTIONS },
  { test: (p) => p === 'financial.incoterms' || p === 'incoterms', options: INCOTERMS_OPTIONS },
  { test: (p) => p === 'financial.payment_method' || p === 'payment_method', options: PAYMENT_METHOD_OPTIONS },
  { test: (p) => p === 'financial.currency' || p === 'currency', options: CURRENCY_OPTIONS },
  { test: (p) => p === 'financial.vat_rate' || p === 'vat_rate', options: VAT_OPTIONS },
  { test: (p) => p === 'legal_compliance.governing_law', options: GOVERNING_LAW_OPTIONS },
  { test: (p) => p === 'legal_compliance.dispute_jurisdiction', options: DISPUTE_JURISDICTION_OPTIONS },
  { test: (p) => p === 'storage.media_type', options: MEDIA_TYPE_OPTIONS },
  { test: (p) => p === 'admin.registration_journal', options: REGISTRATION_JOURNAL_OPTIONS },
  { test: (p) => p === 'admin.department' || p === 'department', options: DEPARTMENT_OPTIONS },
  { test: (p) => p === 'contract_type', options: CONTRACT_TYPE_OPTIONS },
  { test: (p) => p === 'language', options: LANGUAGE_OPTIONS },
  { test: (p) => p === 'lifecycle.renewal_terms', options: RENEWAL_TERMS_OPTIONS },
]

export function getFieldSelectOptions(field: Pick<DatasetFieldDef, 'path' | 'type' | 'options'>): SelectOption[] {
  if (field.options?.length) return field.options
  if (field.type === 'currency') return CURRENCY_OPTIONS
  for (const rule of PATH_RULES) {
    if (rule.test(field.path)) return rule.options
  }
  return []
}

export function fieldUsesSelect(field: Pick<DatasetFieldDef, 'path' | 'type' | 'options'>): boolean {
  return field.type === 'enum' || field.type === 'currency' || getFieldSelectOptions(field).length > 0
}
