# Document Task Wizard — проектная спецификация

> Мастер «задача → тип документа → анкета → Word/PDF» для DocFlow ERP.
> Статус: **проект**. Версия 1.0.

## 1. Цель

Пользователь выбирает бизнес-задачу, заполняет анкету с выпадающими списками, получает Word и/или PDF, документ попадает в review workflow.

**Сейчас:** Generate создаёт только plain text (.txt). Задачи и Word/PDF нет.

## 2. UX — 4 шага

| Шаг | UI | Источник данных |
|-----|-----|-----------------|
| 1. Задача | Выпадающий список | `docs/tasks.json` → `GET /api/v1/tasks` |
| 2. Тип документа | Выпадающий список (фильтр по задаче) | `doc_types[]` или `category` → `GET /doc-types` |
| 3. Анкета | Поля + enum/select | `GET /datasets/{id}` (23 dataset, 1:1 с doc_type) |
| 4. Формат | Word / PDF / Word+PDF | `output_formats` в tasks.json |

### Заявка на оплату

| UI label | doc_type | dataset | шаблон (фаза 2) |
|----------|----------|---------|-------------------|
| Proforma / заявка | payment_invoice | accounting_payment_invoice | accounting_payment_invoice.docx |
| Счёт на оплату | invoice | accounting_invoice | accounting_invoice.docx |
| Платёжное поручение | payment_order | bank_payment_order | bank_payment_order.docx |

## 3. Архитектура

```
TaskWizard (React)
  → GET /tasks, /doc-types, /datasets/{id}
  → POST /documents/preview-render  (без сохранения)
  → POST /documents/generate        (docx/pdf → MinIO → review)

template_renderer.py
  → docxtpl + docs/templates/{dataset_id}.docx
  → pdf_converter (LibreOffice headless)
  → fallback: python-docx + render_document_text

orchestrator.process_generated (расширить)
  → storage.upload_file(docx|pdf)
  → Extraction из fields_json пользователя (без LLM)
  → status: needs_review
```

## 4. API (новое / расширение)

### GET /api/v1/tasks
Возвращает `docs/tasks.json`.

### POST /api/v1/documents/generate (расширить)
```json
{
  "tenant_id": "uuid",
  "task_id": "payment_request",
  "doc_type": "payment_invoice",
  "fields_json": { "doc_number": "Z-001", "doc_date": "2026-06-20", "seller_bin": "123456789012", "total": 500000 },
  "output_format": "docx | pdf | docx_then_pdf",
  "skip_workflow": false
}
```

### POST /api/v1/documents/preview-render
То же тело, без записи в БД — для превью.

### POST /api/v1/documents/{id}/convert-pdf
docx → pdf после ручной правки Word.

## 5. Расширение анкеты (dataset fields)

Новые типы полей в `docs/datasets/*.json`:

- `enum` + `options[]` — выпадающий список
- `counterparty` — выбор из справочника контрагентов
- `currency` — preset (KZT, USD, EUR)

`DatasetFieldsForm` маппит type → widget.

## 6. Шаблоны

```
docs/templates/
  accounting_esf.docx
  accounting_payment_invoice.docx
  bank_payment_order.docx
  hr_employment.docx
  legal_supply_contract.docx
  _fallback.docx
```

Плейсхолдеры Jinja2: `{{ doc_number }}`, `{{ admin.contract_id }}`.

Зависимость: `docxtpl`. PDF: LibreOffice в Docker.

## 7. Frontend — компоненты

```
CreateDocumentForm
  └── TaskWizard (новый, заменяет DocumentGeneratorForm)
        ├── TaskStepSelect
        ├── DocTypeStepSelect
        ├── DatasetFieldsForm (enum, counterparty)
        ├── OutputFormatSelect
        ├── CompletenessBar
        └── WizardActions (Скачать | Создать в системе)
```

Deep-link: `/documents/new?task=payment_request&doc_type=payment_invoice&format=docx`

## 8. Фазы реализации

| Фаза | Срок | Результат |
|------|------|-----------|
| 1. Task wizard UI | 1–2 дн | 2 dropdown + enum fields; generate как text |
| 2. Word | 2–3 дн | docxtpl, 5 шаблонов P0, скачать docx |
| 3. PDF | 1–2 дн | LO convert, превью в правой панели |
| 4. Polish | 1–2 дн | CounterpartyPicker, все шаблоны, тесты |

## 9. Связь с кодом

| Существует | Файл |
|------------|------|
| 23 doc_type → dataset | `doc_type_specs.py`, `docs/datasets/` |
| Text render | `document_generator.py` |
| Generate endpoint | `routes.py` POST /documents/generate |
| UI Generate | `DocumentGeneratorForm.tsx` |
| Storage | `storage.py` |
| PDF preview | `DocumentSourcePreview.tsx` |

## 10. Открытые вопросы

1. Автонумерация doc_number per tenant?
2. Черновик анкеты в localStorage?
3. PDF watermark DRAFT до approve?
4. Отдельная сущность PaymentRequest или достаточно Document?

---

См. также: `docs/tasks.json` — машиночитаемый каталог задач.
