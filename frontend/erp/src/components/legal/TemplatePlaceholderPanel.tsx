import { useCallback, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import { api } from '@/lib/api'
import { formatPlaceholder, field_path_to_docxtpl_key, toDocxPlaceholder, buildRuKeysFromSections } from '@/lib/templatePlaceholders'
import type { DatasetSection } from '@/lib/types'
import { Check, Copy, Highlighter, Plus, RefreshCw, Search, Sparkles, Bot } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface DocxAnalysis {
  placeholders: string[]
  compliance: {
    score_pct: number
    covered_fields: number
    total_fields: number
    missing_fields: string[]
    recommended_covered?: number
    recommended_total?: number
    is_compliant?: boolean
  }
  updated_at?: string | null
}

interface TemplatePlaceholderPanelProps {
  sections: DatasetSection[]
  analysis?: DocxAnalysis | null
  analysisLoading?: boolean
  onRefreshAnalysis?: () => void
  templateId?: string | null
  tenantId?: string | null
  onPlaceholdersApplied?: () => void
  compact?: boolean
}

type FilterMode = 'all' | 'used' | 'missing'

function pathToDocxKey(path: string, label?: string, ruKeys?: Map<string, string>): string {
  return field_path_to_docxtpl_key(path, label, ruKeys)
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    document.body.removeChild(area)
  }
}

export function TemplatePlaceholderPanel({
  sections,
  analysis,
  analysisLoading,
  onRefreshAnalysis,
  templateId,
  tenantId,
  onPlaceholdersApplied,
  compact = false,
}: TemplatePlaceholderPanelProps) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<FilterMode>('all')
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const [insertedPath, setInsertedPath] = useState<string | null>(null)
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => new Set(sections.map((s) => s.title)))

  const canInsert = Boolean(templateId && tenantId)

  const applyPlaceholders = useMutation({
    mutationFn: (payload: {
      mode: 'highlight' | 'paths' | 'missing' | 'missing_all' | 'auto'
      paths?: string[]
    }) => api.applyTemplatePlaceholders(templateId!, tenantId!, payload),
    onSuccess: () => {
      onPlaceholdersApplied?.()
      onRefreshAnalysis?.()
    },
  })

  const foundSet = useMemo(
    () => new Set((analysis?.placeholders ?? []).map((k) => k.toLowerCase())),
    [analysis?.placeholders],
  )

  const missingSet = useMemo(
    () => new Set((analysis?.compliance?.missing_fields ?? []).map((p) => p.toLowerCase())),
    [analysis?.compliance?.missing_fields],
  )

  const ruKeys = useMemo(() => buildRuKeysFromSections(sections), [sections])

  const fields = useMemo(() => {
    return sections.flatMap((section) =>
      section.fields.map((field) => ({
        path: field.path,
        label: field.label,
        priority: field.priority,
        sectionTitle: section.title,
        docxKey: pathToDocxKey(field.path, field.label, ruKeys),
        placeholder: formatPlaceholder(field.path, 'docx', field.label, ruKeys),
      })),
    )
  }, [sections, ruKeys])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return fields.filter((field) => {
      const used = foundSet.has(field.docxKey.toLowerCase())
      if (filter === 'used' && !used) return false
      if (filter === 'missing') {
        if (!analysis) return false
        if (used) return false
      }
      if (!q) return true
      return (
        field.label.toLowerCase().includes(q)
        || field.path.toLowerCase().includes(q)
        || field.docxKey.toLowerCase().includes(q)
        || field.placeholder.toLowerCase().includes(q)
      )
    })
  }, [fields, filter, foundSet, missingSet, search])

  const grouped = useMemo(() => {
    const map = new Map<string, typeof filtered>()
    for (const field of filtered) {
      const list = map.get(field.sectionTitle) ?? []
      list.push(field)
      map.set(field.sectionTitle, list)
    }
    return map
  }, [filtered])

  const copyPlaceholder = useCallback(async (path: string) => {
    const text = toDocxPlaceholder(path)
    await copyText(text)
    setCopiedPath(path)
    window.setTimeout(() => setCopiedPath((current) => (current === path ? null : current)), 1500)
  }, [])

  const insertPlaceholder = useCallback(async (path: string) => {
    if (!canInsert) return
    await applyPlaceholders.mutateAsync({ mode: 'paths', paths: [path] })
    setInsertedPath(path)
    window.setTimeout(() => setInsertedPath((current) => (current === path ? null : current)), 2000)
  }, [applyPlaceholders, canInsert])

  const toggleSection = (title: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev)
      if (next.has(title)) next.delete(title)
      else next.add(title)
      return next
    })
  }

  const score = analysis?.compliance?.score_pct ?? null

  return (
    <div className={cn('flex min-h-0 flex-col', compact ? 'gap-2' : 'gap-3')}>
      <div className="shrink-0 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className={cn('font-semibold text-slate-900', compact ? 'text-xs' : 'text-sm')}>
              Плейсхолдеры Word
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
              Формат: {'{{ номер_договора }}'}, {'{{ покупатель }}'} — на русском
            </p>
          </div>
          {onRefreshAnalysis && (
            <Button
              type="button"
              variant="outline"
              className="h-7 shrink-0 px-2 text-[10px]"
              onClick={onRefreshAnalysis}
              loading={analysisLoading}
              title="Проверить документ"
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          )}
        </div>

        {score != null && (
          <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2">
            <span className="text-[11px] text-slate-600">Обязательные поля в документе</span>
            <div className="ml-auto flex items-center gap-2">
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    score >= 100 ? 'bg-emerald-500' : score >= 50 ? 'bg-amber-500' : 'bg-red-400',
                  )}
                  style={{ width: `${Math.min(score, 100)}%` }}
                />
              </div>
              <Badge className={score >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}>
                {Math.round(score)}%
              </Badge>
            </div>
          </div>
        )}

        {canInsert && (
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              loading={applyPlaceholders.isPending}
              onClick={() => applyPlaceholders.mutate({ mode: 'highlight' })}
              title="Подсветить существующие {{ }} жёлтым"
            >
              <Highlighter className="h-3 w-3" /> Подсветить
            </Button>
            <Button
              type="button"
              variant="primary"
              className="h-7 px-2 text-[10px]"
              loading={applyPlaceholders.isPending}
              onClick={() => applyPlaceholders.mutate({ mode: 'auto' })}
              title="Прочитать договор и заменить значения на плейсхолдеры"
            >
              <Bot className="h-3 w-3" /> Договор-бот
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              loading={applyPlaceholders.isPending}
              onClick={() => applyPlaceholders.mutate({ mode: 'missing' })}
              title="Вставить в прочерки и подписи полей"
            >
              <Sparkles className="h-3 w-3" /> Прочерки
            </Button>
          </div>
        )}

        {applyPlaceholders.isError && (
          <p className="text-[11px] text-red-600">
            {applyPlaceholders.error instanceof Error ? applyPlaceholders.error.message : 'Ошибка вставки'}
          </p>
        )}
        {applyPlaceholders.isSuccess && applyPlaceholders.data?.changed && (
          <p className="text-[11px] text-emerald-700">
            {applyPlaceholders.data.report.mode === 'auto' ? (
              <>
                Бот: {(applyPlaceholders.data.report as { replaced?: string[] }).replaced?.length ?? 0}{' '}
                замен в тексте, {applyPlaceholders.data.report.inserted.length} плейсхолдеров всего.
              </>
            ) : (
              <>
                В текст договора: {applyPlaceholders.data.report.inserted.length} вставлено,{' '}
                {applyPlaceholders.data.report.highlighted.length} подсвечено.
              </>
            )}{' '}
            Документ обновится слева.
          </p>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск поля или плейсхолдера…"
            className="h-8 pl-8 text-xs"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {(['all', 'used', 'missing'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilter(mode)}
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors',
                filter === mode
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
              )}
            >
              {mode === 'all' ? 'Все' : mode === 'used' ? 'В документе' : 'Не хватает'}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <p className="p-4 text-center text-xs text-slate-500">Ничего не найдено</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {[...grouped.entries()].map(([sectionTitle, sectionFields]) => {
              const open = expandedSections.has(sectionTitle)
              return (
                <div key={sectionTitle}>
                  <button
                    type="button"
                    onClick={() => toggleSection(sectionTitle)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 hover:bg-slate-50"
                  >
                    {sectionTitle}
                    <span className="font-normal normal-case text-slate-400">{sectionFields.length}</span>
                  </button>
                  {open && (
                    <ul className="border-t border-slate-100">
                      {sectionFields.map((field) => {
                        const used = foundSet.has(field.docxKey.toLowerCase())
                        const missing = missingSet.has(field.path.toLowerCase())
                        const copied = copiedPath === field.path
                        const inserted = insertedPath === field.path
                        return (
                          <li
                            key={field.path}
                            className="flex items-start gap-2 border-b border-slate-50 px-3 py-2 last:border-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs font-medium text-slate-800">{field.label}</p>
                                {field.priority === 'required' && (
                                  <span className="text-[9px] font-medium text-red-500">обяз.</span>
                                )}
                                {analysis && (
                                  <span
                                    className={cn(
                                      'rounded px-1 py-0.5 text-[9px] font-medium',
                                      used
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : missing
                                          ? 'bg-red-50 text-red-600'
                                          : 'bg-slate-100 text-slate-500',
                                    )}
                                  >
                                    {used ? 'есть' : missing ? 'нет' : '—'}
                                  </span>
                                )}
                              </div>
                              <code className="mt-0.5 block break-all font-mono text-[10px] text-yellow-700 bg-yellow-50 px-1 rounded">
                                {field.placeholder}
                              </code>
                            </div>
                            <div className="flex shrink-0 flex-col gap-1">
                              {canInsert && !used && (
                                <Button
                                  type="button"
                                  variant="primary"
                                  className="h-7 px-2 text-[10px]"
                                  loading={applyPlaceholders.isPending}
                                  onClick={() => insertPlaceholder(field.path)}
                                  title="Вставить в документ на место прочерка или подписи"
                                >
                                  {inserted ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Plus className="h-3 w-3" />
                                  )}
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                className="h-7 px-2 text-[10px]"
                                onClick={() => copyPlaceholder(field.path)}
                                title="Копировать для вставки в Word"
                              >
                                {copied ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </Button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {analysis?.placeholders?.length ? (
        <details className="shrink-0 rounded-md border border-slate-200 bg-slate-50 text-[10px]">
          <summary className="cursor-pointer px-2.5 py-1.5 font-medium text-slate-600">
            Найдено в документе ({analysis.placeholders.length})
          </summary>
          <p className="border-t border-slate-200 px-2.5 py-2 font-mono leading-relaxed text-slate-600">
            {analysis.placeholders.join(', ')}
          </p>
        </details>
      ) : null}
    </div>
  )
}
