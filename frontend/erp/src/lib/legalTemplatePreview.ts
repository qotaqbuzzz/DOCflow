import type { TemplatePreviewState } from '@/context/DocumentPreviewContext'
import type { LegalTemplate } from '@/lib/types'

export function dedupeTemplates(items: LegalTemplate[]): LegalTemplate[] {
  return Array.from(new Map(items.map((t) => [t.id, t])).values())
}

export function buildTemplatePreviewState(
  tpl: LegalTemplate,
  tenantId?: string,
): TemplatePreviewState {
  return {
    title: tpl.title,
    format: tpl.template_format === 'docx' ? 'docx' : 'text',
    text: tpl.template_format === 'docx' ? undefined : tpl.body_template,
    templateId: tpl.template_format === 'docx' ? tpl.id : undefined,
    tenantId,
    revision: tpl.updated_at ?? null,
    docType: tpl.doc_type,
    category: 'legal',
  }
}
