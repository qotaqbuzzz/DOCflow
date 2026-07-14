import type { LegalTemplate } from '@/lib/types'

/** Pick the best legal template for a document type (tenant Word template preferred). */
export function resolveTemplateForDocType(
  templates: LegalTemplate[],
  docType: string,
): string {
  const matching = templates.filter((t) => t.doc_type === docType)
  const docx = matching.filter((t) => t.template_format === 'docx' && !t.is_builtin)
  if (docx.length) {
    const tenantScoped = docx.filter((t) => t.tenant_id)
    return (tenantScoped[0] ?? docx[0]).id
  }
  const textCustom = matching.filter((t) => !t.is_builtin)
  if (textCustom.length) {
    const tenantScoped = textCustom.filter((t) => t.tenant_id)
    return (tenantScoped[0] ?? textCustom[0]).id
  }
  const builtinDocx = matching.filter((t) => t.is_builtin && t.template_format === 'docx')
  if (builtinDocx.length) {
    return builtinDocx[0].id
  }
  return ''
}

export function resolveLegalTemplateId(
  templates: LegalTemplate[],
  docType: string,
  pinnedTemplateId?: string,
): string {
  if (!docType) return ''
  if (pinnedTemplateId) {
    const pinned = templates.find((t) => t.id === pinnedTemplateId)
    if (pinned?.doc_type === docType) return pinnedTemplateId
  }
  return resolveTemplateForDocType(templates, docType)
}
