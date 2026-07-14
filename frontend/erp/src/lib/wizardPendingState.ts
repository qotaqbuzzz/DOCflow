import type { TextSourceDraft } from '@/components/contracts/create-wizard/TextSourceStep'

let pendingFile: File | null = null
let pendingText: TextSourceDraft | null = null

export function setWizardPendingFile(file: File) {
  pendingFile = file
  pendingText = null
}

export function setWizardPendingText(draft: TextSourceDraft) {
  pendingText = draft
  pendingFile = null
}

export function getWizardPendingFile() {
  return pendingFile
}

export function getWizardPendingText() {
  return pendingText
}

export function clearWizardPending() {
  pendingFile = null
  pendingText = null
}
