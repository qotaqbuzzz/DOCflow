import { getDocumentCardLayout } from '@/lib/documentCardLayouts'
import {
  contractFieldsCardMode,
  resolveContractDatasetId,
} from '@/lib/contractDatasets'
import { defaultDatasetForCategory } from '@/lib/defaultDataset'

export interface DocumentFieldsPresentation {
  datasetId: string | null
  useCardLayout: boolean
  showWordPlaceholders: boolean
  cardMode: 'create' | 'view'
}

/** Unified field panel rules for every document card (create wizard + workspace). */
export function resolveDocumentFieldsPresentation(
  fields: Record<string, unknown>,
  options?: {
    category?: string | null
    hintDocType?: string | null
    extractionDatasetId?: string | null
    hintTemplateDatasetId?: string | null
  },
): DocumentFieldsPresentation {
  const category = options?.category ?? null
  const datasetId =
    resolveContractDatasetId(fields, {
      extractionDatasetId: options?.extractionDatasetId,
      category,
      hintDocType: options?.hintDocType,
      hintTemplateDatasetId: options?.hintTemplateDatasetId,
    }) ?? defaultDatasetForCategory(category)

  const isLegal = category === 'legal'
  const useCardLayout = !isLegal && Boolean(datasetId && getDocumentCardLayout(datasetId))

  return {
    datasetId,
    useCardLayout,
    showWordPlaceholders: false,
    cardMode: contractFieldsCardMode(category),
  }
}
