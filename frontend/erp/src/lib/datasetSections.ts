import type { DatasetSection } from '@/lib/types'

export function datasetHasFieldPath(sections: DatasetSection[] | undefined, path: string): boolean {
  if (!sections?.length) return false
  return sections.some((section) => section.fields.some((field) => field.path === path))
}
