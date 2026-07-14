import type { ConstructorAnswers } from '@/lib/constructorTypes'

const STORAGE_KEY = 'erp:wizard-constructor'

export interface WizardConstructorState {
  answers: ConstructorAnswers
  partiesFields: Record<string, unknown>
  constructorId?: string
}

function readState(): WizardConstructorState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return { answers: {}, partiesFields: {} }
    const parsed = JSON.parse(raw) as WizardConstructorState
    return {
      answers: parsed.answers ?? {},
      partiesFields: parsed.partiesFields ?? {},
      constructorId: parsed.constructorId,
    }
  } catch {
    return { answers: {}, partiesFields: {} }
  }
}

let memory: WizardConstructorState = readState()

export function getWizardConstructorState(): WizardConstructorState {
  return memory
}

export function setWizardConstructorState(patch: Partial<WizardConstructorState>) {
  memory = {
    answers: patch.answers ?? memory.answers,
    partiesFields: patch.partiesFields ?? memory.partiesFields,
    constructorId: patch.constructorId ?? memory.constructorId,
  }
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory))
  } catch {
    /* ignore */
  }
}

export function clearWizardConstructorState() {
  memory = { answers: {}, partiesFields: {} }
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
