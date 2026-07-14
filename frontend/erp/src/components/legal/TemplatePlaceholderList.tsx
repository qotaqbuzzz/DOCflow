import { useCallback, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { formatPlaceholder } from '@/lib/templatePlaceholders'
import type { DatasetSection } from '@/lib/types'
import { Check, Copy } from 'lucide-react'

interface TemplatePlaceholderListProps {
  sections: DatasetSection[]
  variant: 'docx' | 'text'
  title?: string
  defaultOpen?: boolean
}

export function TemplatePlaceholderList({
  sections,
  variant,
  title = 'Поля автозаполнения',
  defaultOpen = true,
}: TemplatePlaceholderListProps) {
  const [copiedPath, setCopiedPath] = useState<string | null>(null)

  const copyPlaceholder = useCallback(async (path: string) => {
    const text = formatPlaceholder(path, variant)
    try {
      await navigator.clipboard.writeText(text)
      setCopiedPath(path)
      window.setTimeout(() => setCopiedPath((current) => (current === path ? null : current)), 1500)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      document.body.removeChild(area)
      setCopiedPath(path)
      window.setTimeout(() => setCopiedPath((current) => (current === path ? null : current)), 1500)
    }
  }, [variant])

  const fields = sections.flatMap((section) =>
    section.fields.map((field) => ({
      path: field.path,
      label: field.label,
      sectionTitle: section.title,
    })),
  )

  if (fields.length === 0) return null

  return (
    <details open={defaultOpen} className="rounded-md border border-slate-200 bg-white text-xs">
      <summary className="cursor-pointer px-3 py-2 font-medium text-slate-700 hover:bg-slate-50">
        {title}
        <span className="ml-2 font-normal text-slate-500">
          ({fields.length} {variant === 'docx' ? 'для Word' : 'для текста'})
        </span>
      </summary>
      <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
        {fields.map(({ path, label, sectionTitle }) => {
          const placeholder = formatPlaceholder(path, variant)
          const copied = copiedPath === path
          return (
            <li key={path} className="flex items-start gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-800">{label}</p>
                <p className="text-[10px] text-slate-400">{sectionTitle}</p>
                <code className="mt-0.5 block break-all font-mono text-[10px] text-slate-600">{placeholder}</code>
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-7 shrink-0 px-2 text-[10px]"
                onClick={() => copyPlaceholder(path)}
                title="Копировать плейсхолдер"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" /> Скопировано
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Копировать
                  </>
                )}
              </Button>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
