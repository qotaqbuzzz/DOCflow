import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import type { LegalTemplate, LegalTemplatePayload } from '@/lib/types'
import { CONTRACT_TEMPLATE_OPTIONS } from '@/lib/fieldSelectOptions'
import { datasetForContractDocType } from '@/lib/contractDatasets'
import { TemplatePlaceholderList } from '@/components/legal/TemplatePlaceholderList'

interface LegalTemplateFormProps {
  template?: LegalTemplate | null
  onSuccess: () => void
  onCancel: () => void
}

export function LegalTemplateForm({ template, onSuccess, onCancel }: LegalTemplateFormProps) {
  const { tenantId } = useTenant()
  const isEdit = Boolean(template && !template.is_builtin && template.id)
  const isDocxTemplate = template?.template_format === 'docx'

  const [title, setTitle] = useState(template?.title ?? '')
  const [description, setDescription] = useState(template?.description ?? '')
  const [docType, setDocType] = useState(template?.doc_type ?? '')
  const [bodyTemplate, setBodyTemplate] = useState(template?.body_template ?? '')

  const resolvedDatasetId = datasetForContractDocType(docType)

  const dataset = useQuery({
    queryKey: ['dataset', resolvedDatasetId],
    queryFn: () => api.getDataset(resolvedDatasetId!),
    enabled: !!resolvedDatasetId,
  })

  useEffect(() => {
    if (!docType && CONTRACT_TEMPLATE_OPTIONS.length) {
      setDocType(CONTRACT_TEMPLATE_OPTIONS[0].value)
    }
  }, [docType])

  useEffect(() => {
    if (template) {
      setTitle(template.title)
      setDescription(template.description ?? '')
      setDocType(template.doc_type)
      setBodyTemplate(template.body_template)
    }
  }, [template])

  const save = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new Error('Выберите tenant')

      const payload: LegalTemplatePayload = {
        title: title.trim(),
        description: description.trim() || undefined,
        doc_type: docType,
        body_template: bodyTemplate,
        template_format: 'text',
      }
      if (isEdit && template) {
        return api.updateLegalTemplate(template.id, tenantId, payload)
      }
      return api.createLegalTemplate(tenantId, payload)
    },
    onSuccess: () => onSuccess(),
  })

  const compliance = useQuery({
    queryKey: ['template-compliance', template?.id, bodyTemplate, docType],
    queryFn: () => api.getTemplateCompliance(template?.id ?? `builtin:${docType}`),
    enabled: Boolean(docType && (template?.id || docType)),
    staleTime: 2000,
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    save.mutate()
  }

  const loadBuiltinBody = () => {
    if (!template?.is_builtin) return
    setBodyTemplate(template.body_template)
  }

  const canSubmit = Boolean(tenantId && title.trim() && docType && bodyTemplate.trim())

  if (isDocxTemplate) {
    return (
      <p className="text-sm text-slate-600">
        Word-шаблоны редактируются в редакторе OnlyOffice. Закройте эту форму и нажмите «Редактировать в Word».
      </p>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        label="Название шаблона"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Договор поставки (ТОО Пример)"
        required
      />
      <Input
        label="Описание"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Краткое описание для юристов"
      />
      <Select
        label="Тип документа"
        value={docType}
        onChange={(e) => setDocType(e.target.value)}
        options={CONTRACT_TEMPLATE_OPTIONS}
        placeholder="Выберите тип..."
        disabled={Boolean(isEdit)}
      />

      {compliance.data && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-slate-600">Соответствие анкете:</span>
          <Badge
            className={
              (compliance.data as { is_compliant?: boolean }).is_compliant
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-800'
            }
          >
            {String((compliance.data as { score_pct?: number }).score_pct ?? 0)}%
          </Badge>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-slate-600">Текст шаблона</label>
        <p className="text-xs text-slate-500">
          Используйте плейсхолдеры: {'{{admin.contract_id}}'}, {'{{admin.signing_date}}'},
          {' {{parties[role=seller].legal_name}}'}, {'{{financial.currency}}'}
        </p>
        {dataset.data && (
          <TemplatePlaceholderList
            sections={dataset.data.sections}
            variant="text"
            title={`Поля анкеты (${dataset.data.title})`}
          />
        )}
        <textarea
          value={bodyTemplate}
          onChange={(e) => setBodyTemplate(e.target.value)}
          rows={16}
          required
          className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-800 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          placeholder="ДОГОВОР № {{admin.contract_id}}..."
        />
      </div>

      {template?.is_builtin && (
        <Button type="button" variant="outline" onClick={loadBuiltinBody}>
          Восстановить встроенный текст
        </Button>
      )}

      {!canSubmit && tenantId && (
        <p className="text-sm text-amber-700">
          {!title.trim()
            ? 'Укажите название шаблона.'
            : !docType
              ? 'Загрузка типов документов…'
              : !bodyTemplate.trim()
                ? 'Заполните текст шаблона.'
                : null}
        </p>
      )}
      {!tenantId && (
        <p className="text-sm text-amber-700">Выберите организацию (tenant) в верхней панели.</p>
      )}
      {save.isError && (
        <p className="text-sm text-red-600">
          {save.error instanceof ApiError
            ? save.error.message
            : save.error instanceof Error
              ? save.error.message
              : 'Ошибка сохранения'}
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
        <Button type="button" variant="outline" onClick={onCancel}>
          Отмена
        </Button>
        <Button type="submit" loading={save.isPending} disabled={!canSubmit}>
          {isEdit ? 'Сохранить' : 'Создать шаблон'}
        </Button>
      </div>
    </form>
  )
}
