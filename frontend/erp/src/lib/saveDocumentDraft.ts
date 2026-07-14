import { api } from '@/lib/api'
import type { SaveDocumentDraftResponse } from '@/lib/types'

/** Сохранить черновик документа (поля + статус draft). */
export async function saveDocumentDraft(
  documentId: string,
  fields: Record<string, unknown>,
  options?: { onlyoffice_draft_id?: string | null; preserve_word?: boolean },
): Promise<SaveDocumentDraftResponse> {
  return api.saveDocumentDraft(documentId, fields, {
    onlyoffice_draft_id: options?.onlyoffice_draft_id,
    preserve_word: options?.preserve_word,
  })
}
