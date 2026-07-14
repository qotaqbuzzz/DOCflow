import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { extractContractDocType } from '@/lib/contractDatasets'
import { resolveDocumentFieldsPresentation } from '@/lib/documentFieldsPresentation'

export interface UseContractFieldsPresentationOptions {
  fields: Record<string, unknown>
  category?: string | null
  hintDocType?: string | null
  extractionDatasetId?: string | null
  /** Pre-resolved template dataset (e.g. TaskWizard after template fetch). */
  templateDatasetId?: string | null
  boundTemplateId?: string | null
  tenantId?: string | null
}

/** Shared dataset / placeholder resolution for TaskWizard and DocumentFieldsPanel. */
export function useContractFieldsPresentation({
  fields,
  category,
  hintDocType,
  extractionDatasetId,
  templateDatasetId,
  boundTemplateId,
  tenantId,
}: UseContractFieldsPresentationOptions) {
  const resolvedBoundTemplateId = boundTemplateId
    ?? (typeof fields._template_id === 'string' ? fields._template_id : null)

  const boundTemplate = useQuery({
    queryKey: ['legal-template', resolvedBoundTemplateId, tenantId],
    queryFn: () => api.getLegalTemplate(resolvedBoundTemplateId!, tenantId!),
    enabled: !!resolvedBoundTemplateId && !!tenantId && !templateDatasetId,
    staleTime: 60_000,
  })

  const effectiveHintDocType = hintDocType
    ?? extractContractDocType(fields, null)
    ?? undefined

  const hintTemplateDatasetId = templateDatasetId
    ?? boundTemplate.data?.dataset_id
    ?? (typeof fields._dataset_id === 'string' ? fields._dataset_id : null)

  const presentation = useMemo(
    () => resolveDocumentFieldsPresentation(fields, {
      category,
      hintDocType: effectiveHintDocType,
      extractionDatasetId,
      hintTemplateDatasetId,
    }),
    [fields, category, effectiveHintDocType, extractionDatasetId, hintTemplateDatasetId],
  )

  return {
    ...presentation,
    effectiveHintDocType,
    hintTemplateDatasetId,
    boundTemplateId: resolvedBoundTemplateId,
    boundTemplate,
  }
}
