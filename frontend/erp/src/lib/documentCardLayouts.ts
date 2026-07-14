import type { DatasetFieldDef } from '@/lib/types'
import type { FieldTier } from '@/lib/fieldTiers'

export type CardPlacement = 'main' | 'sidebar'

export type CardSectionLayout = 'stack' | 'party' | 'terms' | 'note' | 'sidebar' | 'table' | 'tags'

export interface TableColumnDef {
  key: string
  label: string
}

export interface CardFieldDef extends DatasetFieldDef {
  colSpan?: 1 | 2 | 3
  readOnly?: boolean
  group?: 'left' | 'right' | 'inline'
  kind?: 'status' | 'open-link'
  highlight?: boolean
  /** create = форма создания; registry = учёт; archive = делопроизводство */
  tier?: FieldTier
}

export interface CardSectionDef {
  id: string
  title: string
  placement: CardPlacement
  layout?: CardSectionLayout
  tableKey?: string
  columns?: TableColumnDef[]
  fields: CardFieldDef[]
  tier?: FieldTier
}

export interface DocumentCardLayout {
  datasetIds: string[]
  title?: string
  sections: CardSectionDef[]
}

const VAT_OPTIONS = [
  { value: '0', label: '0%' },
  { value: '12', label: '12%' },
  { value: '16', label: '16%' },
  { value: '20', label: '20%' },
]

const MEDIA_OPTIONS = [
  { value: 'paper', label: 'Бумажный' },
  { value: 'electronic', label: 'Электронный' },
]

const LEGAL_TRADE_LAYOUT: DocumentCardLayout = {
  datasetIds: [
    'legal_trade_contract',
  ],
  title: 'Договор',
  sections: [
    {
      id: 'basic',
      title: 'Основное',
      placement: 'main',
      layout: 'stack',
      tier: 'create',
      fields: [
        { path: 'admin.contract_id', label: 'Номер договора', type: 'string', priority: 'required', alternates: ['contract_number'], highlight: true },
        { path: 'admin.document_type', label: 'Тип договора', type: 'enum', priority: 'required', alternates: ['doc_type'], highlight: true },
        { path: 'admin.signing_date', label: 'Дата подписания', type: 'date', priority: 'required', alternates: ['contract_date'] },
        { path: 'admin.document_kind', label: 'Вид документа', type: 'enum', priority: 'recommended', highlight: true },
        { path: 'admin.parent_contract_id', label: 'Основной договор', type: 'contract', priority: 'recommended', colSpan: 3, highlight: true },
        { path: 'admin.category', label: 'Категория', type: 'enum', priority: 'optional', highlight: true, alternates: ['commodity_group'], tier: 'registry' },
        { path: 'admin.is_standard', label: 'Типовой', type: 'boolean', priority: 'optional', group: 'inline', tier: 'registry' },
        { path: 'admin.is_framework', label: 'Рамочный', type: 'boolean', priority: 'optional', group: 'inline', tier: 'registry' },
        { path: 'admin.responsible_person', label: 'Исполнитель', type: 'string', priority: 'recommended', highlight: true, tier: 'registry' },
      ],
    },
    {
      id: 'our_side',
      title: 'Наша сторона',
      placement: 'main',
      layout: 'party',
      tier: 'create',
      fields: [
        { path: 'parties[role=seller].legal_name', label: 'Наша орг.', type: 'counterparty', priority: 'required', group: 'left', highlight: true, alternates: ['parties[role=seller].name', 'seller'] },
        { path: 'parties[role=seller].bin', label: 'БИН/ИНН', type: 'string', priority: 'optional', group: 'left' },
        { path: 'parties[role=seller].signatory_name', label: 'Подписал', type: 'string', priority: 'recommended', group: 'left', alternates: ['parties[role=seller].director_name'] },
        { path: 'parties[role=seller].authority_reference', label: 'Основание', type: 'enum', priority: 'optional', group: 'left', tier: 'registry' },
        { path: 'parties[role=seller].country', label: 'Страна', type: 'enum', priority: 'optional', group: 'left', tier: 'registry' },
        { path: 'parties[role=seller].address', label: 'Адрес', type: 'text', priority: 'optional', group: 'left', colSpan: 3, tier: 'registry' },
        { path: 'admin.department', label: 'Подразделение', type: 'enum', priority: 'optional', group: 'right', tier: 'registry' },
        { path: 'parties[role=seller].bank_account', label: 'Расчётный счёт', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
        { path: 'parties[role=seller].bank_name', label: 'Банк', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
        { path: 'parties[role=seller].swift', label: 'SWIFT', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
      ],
    },
    {
      id: 'counterparty',
      title: 'Контрагент',
      placement: 'main',
      layout: 'party',
      tier: 'create',
      fields: [
        { path: 'parties[role=buyer].legal_name', label: 'Контрагент', type: 'counterparty', priority: 'required', group: 'left', highlight: true, alternates: ['parties[role=buyer].name', 'buyer'] },
        { path: 'parties[role=buyer].bin', label: 'БИН/ИНН', type: 'string', priority: 'optional', group: 'left' },
        { path: 'parties[role=buyer].signatory_name', label: 'Подписал', type: 'string', priority: 'recommended', group: 'left', alternates: ['parties[role=buyer].director_name'] },
        { path: 'parties[role=buyer].authority_reference', label: 'Основание', type: 'enum', priority: 'optional', group: 'left', tier: 'registry' },
        { path: 'parties[role=buyer].country', label: 'Страна', type: 'enum', priority: 'optional', group: 'left', tier: 'registry' },
        { path: 'parties[role=buyer].address', label: 'Адрес', type: 'text', priority: 'optional', group: 'left', colSpan: 3, tier: 'registry' },
        { path: 'parties[role=buyer].contact_email', label: 'Контакт', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
        { path: 'parties[role=buyer].bank_account', label: 'Расчётный счёт', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
        { path: 'parties[role=buyer].bank_name', label: 'Банк', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
        { path: 'parties[role=buyer].swift', label: 'SWIFT', type: 'string', priority: 'optional', group: 'right', tier: 'registry' },
      ],
    },
    {
      id: 'terms',
      title: 'Условия',
      placement: 'main',
      layout: 'terms',
      tier: 'create',
      fields: [
        { path: 'admin.effective_date', label: 'Действует с', type: 'date', priority: 'recommended', alternates: ['valid_from'] },
        { path: 'lifecycle.expiration_date', label: 'Действует по', type: 'date', priority: 'required', alternates: ['valid_until'] },
        { path: 'financial.total_contract_value', label: 'Общая сумма', type: 'number', priority: 'recommended', alternates: ['total_amount'] },
        { path: 'financial.currency', label: 'Валюта', type: 'currency', priority: 'required', alternates: ['currency'] },
        { path: 'financial.payment_terms_text', label: 'Условия оплаты', type: 'text', priority: 'recommended', colSpan: 3 },
        { path: 'financial.incoterms', label: 'Инкотермс', type: 'enum', priority: 'optional', alternates: ['incoterms'] },
        { path: 'lifecycle.notice_period_days', label: 'Дней для завершения', type: 'number', priority: 'optional', tier: 'registry' },
        { path: 'commodity_group', label: 'Товарная группа', type: 'enum', priority: 'optional', tier: 'registry' },
        { path: 'total_quantity', label: 'Кол-во', type: 'number', priority: 'recommended', alternates: ['quantity', 'contract_quantity'], tier: 'registry' },
        { path: 'operation_type', label: 'Тип операции', type: 'enum', priority: 'optional', tier: 'registry' },
        { path: 'tender_number', label: 'Номер тендера', type: 'string', priority: 'optional', tier: 'registry' },
        { path: 'lifecycle.auto_renewal', label: 'С автопролонгацией', type: 'boolean', priority: 'optional', tier: 'registry' },
        { path: 'financial.vat_rate', label: 'Ставка НДС', type: 'enum', priority: 'optional', options: VAT_OPTIONS, tier: 'registry' },
        { path: 'financial.vat_amount', label: 'Сумма НДС', type: 'number', priority: 'optional', tier: 'registry' },
        { path: 'financial.payment_method', label: 'Способ оплаты', type: 'enum', priority: 'optional', alternates: ['payment_method'], tier: 'registry' },
        { path: 'financial.payment_deadline_days', label: 'Срок оплаты (дней)', type: 'number', priority: 'optional', tier: 'registry' },
        { path: 'financial.price_adjustment_clause', label: 'Изменение цены', type: 'text', priority: 'optional', colSpan: 3, tier: 'registry' },
      ],
    },
    {
      id: 'legal',
      title: 'Правовые условия',
      placement: 'main',
      layout: 'stack',
      tier: 'registry',
      fields: [
        { path: 'legal_compliance.governing_law', label: 'Применимое право', type: 'enum', priority: 'recommended' },
        { path: 'legal_compliance.dispute_jurisdiction', label: 'Подсудность', type: 'enum', priority: 'recommended' },
        { path: 'legal_compliance.force_majeure', label: 'Форс-мажор', type: 'boolean', priority: 'optional' },
        { path: 'legal_compliance.late_payment_penalties', label: 'Неустойка', type: 'text', priority: 'optional', colSpan: 3 },
        { path: 'legal_compliance.liability_cap', label: 'Ограничение ответственности', type: 'text', priority: 'optional', colSpan: 3 },
        { path: 'legal_compliance.confidentiality_clause', label: 'Конфиденциальность', type: 'text', priority: 'optional', colSpan: 3 },
      ],
    },
    {
      id: 'lines',
      title: 'Позиции договора',
      placement: 'main',
      layout: 'table',
      tier: 'registry',
      tableKey: 'lines',
      columns: [
        { key: 'line_no', label: '№' },
        { key: 'commodity', label: 'Товар' },
        { key: 'grade_class', label: 'Сорт' },
        { key: 'quantity', label: 'Кол-во' },
        { key: 'unit', label: 'Ед.' },
        { key: 'unit_price', label: 'Цена' },
        { key: 'line_amount', label: 'Сумма' },
      ],
      fields: [],
    },
    {
      id: 'payment_schedule',
      title: 'График оплат',
      placement: 'main',
      layout: 'table',
      tier: 'registry',
      tableKey: 'payment_terms',
      columns: [
        { key: 'tranche_no', label: 'Транш' },
        { key: 'trigger_event', label: 'Событие' },
        { key: 'days_after_event', label: 'Дней' },
        { key: 'amount_pct', label: '%' },
        { key: 'amount_value', label: 'Сумма' },
        { key: 'currency', label: 'Валюта' },
      ],
      fields: [],
    },
    {
      id: 'deadlines',
      title: 'Контрольные сроки',
      placement: 'main',
      layout: 'table',
      tier: 'registry',
      tableKey: 'deadlines',
      columns: [
        { key: 'deadline_type', label: 'Тип' },
        { key: 'due_date', label: 'Срок' },
        { key: 'due_date_end', label: 'По' },
        { key: 'description', label: 'Описание' },
      ],
      fields: [],
    },
    {
      id: 'triggers',
      title: 'Условия оплаты (триггеры)',
      placement: 'main',
      layout: 'tags',
      tier: 'registry',
      tableKey: 'financial.payment_triggers',
      fields: [],
    },
    {
      id: 'registration',
      title: 'Регистрация',
      placement: 'main',
      layout: 'stack',
      tier: 'archive',
      fields: [
        { path: 'admin.counterparty_number', label: '№ контрагента', type: 'string', priority: 'optional' },
        { path: 'admin.registration_journal', label: 'Журнал регистрации', type: 'enum', priority: 'optional' },
      ],
    },
    {
      id: 'storage',
      title: 'Хранение',
      placement: 'main',
      layout: 'stack',
      tier: 'archive',
      fields: [
        { path: 'storage.media_type', label: 'Вид носителя', type: 'enum', priority: 'optional', options: MEDIA_OPTIONS },
        { path: 'storage.case_file', label: 'Дело', type: 'string', priority: 'optional' },
        { path: 'storage.placement_date', label: 'Дата помещения', type: 'date', priority: 'optional' },
        { path: 'storage.location', label: 'Место хранения', type: 'string', priority: 'optional' },
        { path: 'storage.sheet_count', label: 'Количество листов', type: 'number', priority: 'optional' },
      ],
    },
  ],
}

const INVOICE_LAYOUT: DocumentCardLayout = {
  datasetIds: ['accounting_invoice', 'accounting_payment_invoice'],
  title: 'Счёт на оплату',
  sections: [
    {
      id: 'basic',
      title: 'Основное',
      placement: 'main',
      layout: 'stack',
      fields: [
        { path: 'content', label: 'Имя', type: 'text', priority: 'recommended', colSpan: 3 },
        { path: 'doc_type', label: 'Вид документа', type: 'enum', priority: 'optional', readOnly: true, highlight: true },
        { path: 'purpose', label: 'Описание', type: 'text', priority: 'recommended', colSpan: 3 },
      ],
    },
    {
      id: 'invoice',
      title: 'Счёт',
      placement: 'main',
      layout: 'terms',
      fields: [
        { path: 'doc_number', label: 'Номер счёта', type: 'string', priority: 'required' },
        { path: 'doc_date', label: 'Дата счёта', type: 'date', priority: 'required' },
        { path: 'total', label: 'Общая сумма', type: 'number', priority: 'required' },
        { path: 'currency', label: 'Валюта', type: 'currency', priority: 'recommended' },
        { path: 'vat_rate', label: 'Ставка НДС', type: 'enum', priority: 'optional', options: VAT_OPTIONS },
        { path: 'vat_amount', label: 'Сумма НДС', type: 'number', priority: 'optional' },
        { path: 'payment_deadline', label: 'Оплатить до', type: 'date', priority: 'recommended', colSpan: 3 },
      ],
    },
    {
      id: 'counterparty',
      title: 'Контрагент',
      placement: 'main',
      layout: 'stack',
      fields: [
        { path: 'seller_bin', label: 'Контрагент', type: 'counterparty', priority: 'required', colSpan: 3, highlight: true },
        { path: 'linked_contract_id', label: 'Договор', type: 'string', priority: 'recommended', colSpan: 3, highlight: true },
      ],
    },
    {
      id: 'our_side',
      title: 'Наша сторона',
      placement: 'main',
      layout: 'party',
      fields: [
        { path: 'buyer_bin', label: 'Наша орг.', type: 'string', priority: 'recommended', group: 'left', highlight: true },
        { path: 'department', label: 'Подразделение', type: 'enum', priority: 'optional', group: 'right' },
      ],
    },
    {
      id: 'note',
      title: 'Примечание',
      placement: 'main',
      layout: 'note',
      fields: [
        { path: 'notes', label: 'Примечание', type: 'text', priority: 'optional', colSpan: 3 },
      ],
    },
    {
      id: 'storage',
      title: 'Хранение',
      placement: 'main',
      layout: 'stack',
      fields: [
        { path: 'storage.case_file', label: 'Дело', type: 'string', priority: 'optional' },
        { path: 'storage.placement_date', label: 'Дата помещения', type: 'date', priority: 'optional' },
        { path: 'storage.location', label: 'Место хранения', type: 'string', priority: 'optional' },
        { path: 'storage.sheet_count', label: 'Количество листов', type: 'number', priority: 'optional' },
      ],
    },
  ],
}

const CARD_LAYOUTS: DocumentCardLayout[] = [LEGAL_TRADE_LAYOUT, INVOICE_LAYOUT]

const layoutByDataset = new Map<string, DocumentCardLayout>()
for (const layout of CARD_LAYOUTS) {
  for (const id of layout.datasetIds) {
    layoutByDataset.set(id, layout)
  }
}

export function getDocumentCardLayout(datasetId?: string | null): DocumentCardLayout | null {
  if (!datasetId) return null
  return layoutByDataset.get(datasetId) ?? null
}

export function layoutFromDatasetSections(
  datasetId: string,
  sections: Array<{ id: string; title: string; fields: DatasetFieldDef[] }>,
): DocumentCardLayout {
  return {
    datasetIds: [datasetId],
    sections: sections.map((section) => ({
      id: section.id,
      title: section.title,
      placement: 'main' as const,
      layout: 'stack' as const,
      fields: section.fields.map((field) => ({ ...field, colSpan: 3 as const })),
    })),
  }
}
