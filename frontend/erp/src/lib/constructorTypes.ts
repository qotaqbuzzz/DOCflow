export interface ConstructorOption {
  value: string
  label: string
}

export interface ConstructorQuestion {
  id: string
  type: 'radio' | 'select' | 'date'
  label: string
  required?: boolean
  options?: ConstructorOption[]
  maps_to?: string
  visible_when?: {
    path: string
    equals?: string
    in?: string[]
    not_in?: string[]
  }
  section_id?: string
  section_title?: string
}

export interface ConstructorSection {
  id: string
  title: string
  questions: ConstructorQuestion[]
}

export interface ConstructorFieldMapping {
  from: string
  to: string
}

export interface ConstructorSpec {
  constructor_id: string
  doc_type: string
  template_id: string
  title: string
  description?: string
  field_mappings?: ConstructorFieldMapping[]
  sections: ConstructorSection[]
}

export interface ConstructorSummary {
  constructor_id: string
  title: string
  description?: string
  doc_type: string
}

export type ConstructorAnswers = Record<string, unknown>
