import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Input'
import { api } from '@/lib/api'
import { formatPlaceholder, toDocxPlaceholder, buildRuKeysFromSections, field_path_to_docxtpl_key } from '@/lib/templatePlaceholders'
import type { DatasetSection } from '@/lib/types'
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  FilePenLine,
  Highlighter,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DocxAnalysis } from '@/components/legal/TemplatePlaceholderPanel'

export interface PlaceholderSuggestion {
  path: string
  label: string
  key: string
  find: string
  resolved_find: string
  context: string
  status: 'match' | 'missing_text' | 'already' | 'invalid'
  source: string
  confidence: number
}

export interface MissingFieldRow {
  path: string
  label: string
  key: string
  placeholder: string
}

interface TemplatePlaceholderFixPanelProps {
  sections: DatasetSection[]
  analysis?: DocxAnalysis | null
  analysisLoading?: boolean
  onRefreshAnalysis?: () => void
  templateId?: string | null
  tenantId?: string | null
  onPlaceholdersApplied?: () => void
}

type Step = 'scan' | 'review' | 'done'
type PanelMode = 'bot' | 'manual'
type ManualFilter = 'all' | 'used' | 'missing'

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

function statusLabel(status: PlaceholderSuggestion['status']): string {
  switch (status) {
    case 'match':
      return 'Найдено в Word'
    case 'missing_text':
      return 'Текст не найден'
    case 'already':
      return 'Уже есть'
    case 'invalid':
      return 'Пропущено'
    default:
      return status
  }
}

function statusClass(status: PlaceholderSuggestion['status']): string {
  switch (status) {
    case 'match':
      return 'bg-emerald-50 text-emerald-700'
    case 'missing_text':
      return 'bg-amber-50 text-amber-800'
    case 'already':
      return 'bg-blue-50 text-blue-700'
    default:
      return 'bg-slate-100 text-slate-600'
  }
}

function renderContext(context: string) {
  const parts = context.split(/⟪|⟫/)
  if (parts.length < 3) return <span className="text-slate-600">{context || '—'}</span>
  return (
    <span className="text-slate-600">
      {parts[0]}
      <mark className="rounded bg-yellow-200 px-0.5 text-slate-900">{parts[1]}</mark>
      {parts[2]}
    </span>
  )
}

export function TemplatePlaceholderFixPanel({
  sections,
  analysis,
  analysisLoading,
  onRefreshAnalysis,
  templateId,
  tenantId,
  onPlaceholdersApplied,
}: TemplatePlaceholderFixPanelProps) {
  const canEdit = Boolean(templateId && tenantId)
  const [panelMode, setPanelMode] = useState<PanelMode>('bot')
  const [manualFilter, setManualFilter] = useState<ManualFilter>('missing')
  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    () => new Set(sections.map((s) => s.title)),
  )
  const [step, setStep] = useState<Step>('scan')
  const [search, setSearch] = useState('')
  const [suggestions, setSuggestions] = useState<PlaceholderSuggestion[]>([])
  const [missingFields, setMissingFields] = useState<MissingFieldRow[]>([])
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [findEdits, setFindEdits] = useState<Record<string, string>>({})
  const [manualFind, setManualFind] = useState<Record<string, string>>({})
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const [lastApplied, setLastApplied] = useState<number | null>(null)
  const [highlightNote, setHighlightNote] = useState<string | null>(null)

  const ruKeys = useMemo(() => buildRuKeysFromSections(sections), [sections])

  const foundSet = useMemo(
    () => new Set((analysis?.placeholders ?? []).map((k) => k.toLowerCase())),
    [analysis?.placeholders],
  )

  const missingSet = useMemo(
    () => new Set((analysis?.compliance?.missing_fields ?? []).map((p) => p.toLowerCase())),
    [analysis?.compliance?.missing_fields],
  )

  const catalogFields = useMemo(
    () =>
      sections.flatMap((section) =>
        section.fields.map((field) => ({
          path: field.path,
          label: field.label,
          priority: field.priority,
          sectionTitle: section.title,
          docxKey: field_path_to_docxtpl_key(field.path, field.label, ruKeys),
          placeholder: formatPlaceholder(field.path, 'docx', field.label, ruKeys),
        })),
      ),
    [sections, ruKeys],
  )

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase()
    return catalogFields.filter((field) => {
      const used = foundSet.has(field.docxKey.toLowerCase())
      if (manualFilter === 'used' && !used) return false
      if (manualFilter === 'missing' && used) return false
      if (!q) return true
      return (
        field.label.toLowerCase().includes(q)
        || field.path.toLowerCase().includes(q)
        || field.docxKey.toLowerCase().includes(q)
        || field.placeholder.toLowerCase().includes(q)
      )
    })
  }, [catalogFields, foundSet, manualFilter, search])

  const groupedCatalog = useMemo(() => {
    const map = new Map<string, typeof filteredCatalog>()
    for (const field of filteredCatalog) {
      const list = map.get(field.sectionTitle) ?? []
      list.push(field)
      map.set(field.sectionTitle, list)
    }
    return map
  }, [filteredCatalog])

  const scan = useQuery({
    queryKey: ['placeholder-scan', templateId, tenantId],
    queryFn: () => api.scanTemplatePlaceholders(templateId!, tenantId!),
    enabled: false,
    staleTime: Infinity,
  })

  const autoScanDone = useRef(false)
  const normalizeDone = useRef(false)

  const hasLegacyKeys = useMemo(() => {
    const ru = new Set([...ruKeys.values()].map((k) => k.toLowerCase()))
    return (analysis?.placeholders ?? []).some((k) => {
      const lower = k.toLowerCase()
      if (ru.has(lower)) return false
      return lower === 'content' || /^[a-z][a-z0-9_]*$/i.test(lower)
    })
  }, [analysis?.placeholders, ruKeys])

  useEffect(() => {
    if (!canEdit || !templateId || !tenantId || normalizeDone.current || !hasLegacyKeys) return
    normalizeDone.current = true
    void api
      .applyTemplatePlaceholders(templateId, tenantId, { mode: 'normalize_keys' })
      .then(() => {
        onPlaceholdersApplied?.()
        onRefreshAnalysis?.()
      })
      .catch(() => {
        normalizeDone.current = false
      })
  }, [canEdit, templateId, tenantId, hasLegacyKeys, onPlaceholdersApplied, onRefreshAnalysis])

  const applyReplacements = useMutation({
    mutationFn: (replacements: { path: string; find: string }[]) =>
      api.applyTemplatePlaceholders(templateId!, tenantId!, {
        mode: 'apply_replacements',
        replacements,
        highlight_existing: true,
      }),
    onSuccess: (data) => {
      setLastApplied(data.report.inserted?.length ?? 0)
      setStep('done')
      onPlaceholdersApplied?.()
      onRefreshAnalysis?.()
    },
  })

  const applyBlanks = useMutation({
    mutationFn: (paths: string[]) =>
      api.applyTemplatePlaceholders(templateId!, tenantId!, { mode: 'paths', paths }),
    onSuccess: () => {
      onPlaceholdersApplied?.()
      onRefreshAnalysis?.()
      void scan.refetch()
    },
  })

  const highlight = useMutation({
    mutationFn: () => {
      const texts = suggestions
        .filter((s) => s.status === 'match' && selected[s.path] !== false)
        .map((s) => (findEdits[s.path] || s.resolved_find || s.find).trim())
        .filter((text) => text.length >= 2)
      return api.applyTemplatePlaceholders(templateId!, tenantId!, { mode: 'highlight', texts })
    },
    onSuccess: (data) => {
      const tokenCount = data.report.highlighted?.length ?? 0
      const textCount = data.report.highlighted_texts?.length ?? 0
      const total = tokenCount + textCount
      if (!data.changed || total === 0) {
        setHighlightNote('Нечего подсветить: сначала «Сканировать», затем выберите найденные фрагменты.')
      } else {
        setHighlightNote(
          `Подсвечено: ${textCount ? `${textCount} фрагм.` : ''}${textCount && tokenCount ? ', ' : ''}${tokenCount ? `${tokenCount} плейсхолдеров` : ''}. Документ слева обновится.`,
        )
      }
      onPlaceholdersApplied?.()
      onRefreshAnalysis?.()
    },
    onError: (err) => {
      setHighlightNote(err instanceof Error ? err.message : 'Не удалось подсветить')
    },
  })

  const loadScanResults = useCallback((data: Awaited<ReturnType<typeof api.scanTemplatePlaceholders>>) => {
    const items = (data.suggestions ?? []) as PlaceholderSuggestion[]
    setSuggestions(items)
    setMissingFields((data.missing_fields ?? []) as MissingFieldRow[])
    const nextSelected: Record<string, boolean> = {}
    const nextFind: Record<string, string> = {}
    for (const item of items) {
      nextFind[item.path] = item.resolved_find || item.find
      nextSelected[item.path] = item.status === 'match'
    }
    setSelected(nextSelected)
    setFindEdits(nextFind)
    setStep('review')
  }, [])

  const runScan = useCallback(async () => {
    if (!canEdit) return
    const data = await scan.refetch()
    if (data.data) loadScanResults(data.data)
  }, [canEdit, scan.refetch, loadScanResults, step])

  useEffect(() => {
    if (canEdit && step === 'scan' && !autoScanDone.current && !scan.isFetching) {
      autoScanDone.current = true
      void runScan()
    }
  }, [canEdit, step, scan.isFetching, runScan])

  const filteredSuggestions = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return suggestions
    return suggestions.filter(
      (s) =>
        s.label.toLowerCase().includes(q)
        || s.path.toLowerCase().includes(q)
        || s.find.toLowerCase().includes(q),
    )
  }, [suggestions, search])

  const filteredMissing = useMemo(() => {
    const q = search.trim().toLowerCase()
    const foundKeys = new Set((analysis?.placeholders ?? []).map((k) => k.toLowerCase()))
    return missingFields.filter((m) => {
      if (foundKeys.has(m.key.toLowerCase())) return false
      if (!q) return true
      return m.label.toLowerCase().includes(q) || m.path.toLowerCase().includes(q)
    })
  }, [missingFields, analysis?.placeholders, search])

  const selectedCount = useMemo(
    () => suggestions.filter((s) => selected[s.path] && s.status !== 'already').length,
    [suggestions, selected],
  )

  const applySelected = () => {
    const replacements = suggestions
      .filter((s) => selected[s.path] && s.status !== 'already')
      .map((s) => ({ path: s.path, find: (findEdits[s.path] || s.resolved_find || s.find).trim() }))
      .filter((r) => r.find.length >= 2)
    if (!replacements.length) return
    applyReplacements.mutate(replacements)
  }

  const applyManual = (path: string) => {
    const find = (manualFind[path] || '').trim()
    if (!find) return
    applyReplacements.mutate([{ path, find }])
  }

  const copyPlaceholder = async (path: string, label?: string) => {
    await copyText(toDocxPlaceholder(path, label, ruKeys))
    setCopiedPath(path)
    window.setTimeout(() => setCopiedPath(null), 1500)
  }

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
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="shrink-0 space-y-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">Разметка плейсхолдеров</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
            {panelMode === 'bot'
              ? '1. Бот находит значения → 2. Вы проверяете → 3. Применяете в Word'
              : 'Выделите текст в Word слева → скопируйте плейсхолдер → вставьте (Ctrl+V)'}
          </p>
        </div>

        <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setPanelMode('bot')}
            className={cn(
              'flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[10px] font-medium transition-colors',
              panelMode === 'bot' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-800',
            )}
          >
            <Bot className="h-3 w-3" /> Бот
          </button>
          <button
            type="button"
            onClick={() => setPanelMode('manual')}
            className={cn(
              'flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[10px] font-medium transition-colors',
              panelMode === 'manual' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-800',
            )}
          >
            <FilePenLine className="h-3 w-3" /> Вручную в Word
          </button>
        </div>

        {panelMode === 'bot' && (
        <div className="flex items-center gap-1 text-[10px] text-slate-500">
          {(['scan', 'review', 'done'] as Step[]).map((s, idx) => (
            <div key={s} className="flex items-center gap-1">
              {idx > 0 && <ChevronRight className="h-3 w-3" />}
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 font-medium',
                  step === s ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500',
                )}
              >
                {s === 'scan' ? 'Скан' : s === 'review' ? 'Проверка' : 'Готово'}
              </span>
            </div>
          ))}
        </div>
        )}

        {panelMode === 'bot' && score != null && (
          <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2">
            <span className="text-[11px] text-slate-600">Покрытие обязательных полей</span>
            <Badge className={score >= 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}>
              {Math.round(score)}%
            </Badge>
          </div>
        )}

        {panelMode === 'bot' ? (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant="primary"
            className="h-7 px-2 text-[10px]"
            loading={scan.isFetching}
            onClick={() => void runScan()}
            title="Заново прочитать документ"
          >
            <Bot className="h-3 w-3" /> Сканировать
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-7 px-2 text-[10px]"
            loading={highlight.isPending}
            onClick={() => highlight.mutate()}
          >
            <Highlighter className="h-3 w-3" /> Подсветить
          </Button>
          {onRefreshAnalysis && (
            <Button
              type="button"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              onClick={onRefreshAnalysis}
              loading={analysisLoading}
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          )}
        </div>
        ) : (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant="outline"
            className="h-7 px-2 text-[10px]"
            loading={highlight.isPending}
            onClick={() => highlight.mutate()}
            title="Подсветить {{ }} жёлтым после ручной вставки"
          >
            <Highlighter className="h-3 w-3" /> Подсветить
          </Button>
          {onRefreshAnalysis && (
            <Button
              type="button"
              variant="primary"
              className="h-7 px-2 text-[10px]"
              onClick={onRefreshAnalysis}
              loading={analysisLoading}
            >
              <RefreshCw className="h-3 w-3" /> Проверить документ
            </Button>
          )}
        </div>
        )}

        {panelMode === 'bot' && scan.isError && (
          <p className="flex items-start gap-1.5 text-[11px] text-red-600">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {scan.error instanceof Error ? scan.error.message : 'Ошибка сканирования'}
          </p>
        )}

        {panelMode === 'bot' && step === 'done' && lastApplied != null && (
          <p className="flex items-center gap-1.5 text-[11px] text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Применено {lastApplied} плейсхолдеров. Документ слева обновится.
          </p>
        )}

        {highlightNote && (
          <p className={cn(
            'flex items-start gap-1.5 text-[11px]',
            highlightNote.startsWith('Подсвечено') ? 'text-emerald-700' : 'text-amber-800',
          )}>
            <Highlighter className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {highlightNote}
          </p>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск поля…"
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        {panelMode === 'manual' ? (
          <>
            <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[10px] leading-relaxed text-blue-900">
              <p className="font-semibold">Как исправить вручную</p>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                <li>В OnlyOffice слева найдите нужное значение (номер, сторону, дату…)</li>
                <li>Выделите его и удалите или оставьте выделенным</li>
                <li>Нажмите «Копировать» у поля справа</li>
                <li>Вставьте в Word — появится {'{{ плейсхолдер }}'}</li>
                <li>Нажмите «Проверить документ» — поле станет зелёным</li>
              </ol>
            </div>

            <div className="flex flex-wrap gap-1">
              {(['missing', 'all', 'used'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setManualFilter(mode)}
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors',
                    manualFilter === mode
                      ? 'bg-blue-100 text-blue-800'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                  )}
                >
                  {mode === 'all' ? 'Все поля' : mode === 'used' ? 'Уже в Word' : 'Не хватает'}
                </button>
              ))}
            </div>

            <section className="rounded-lg border border-slate-200 bg-white">
              {filteredCatalog.length === 0 ? (
                <p className="p-4 text-center text-xs text-slate-500">Ничего не найдено</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {[...groupedCatalog.entries()].map(([sectionTitle, sectionFields]) => {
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
                              return (
                                <li
                                  key={field.path}
                                  className="flex items-start gap-2 border-b border-slate-50 px-3 py-2.5 last:border-0"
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
                                          {used ? 'в Word' : missing ? 'нет' : '—'}
                                        </span>
                                      )}
                                    </div>
                                    <code className="mt-1 block break-all rounded bg-yellow-50 px-1 py-0.5 font-mono text-[10px] text-yellow-800">
                                      {field.placeholder}
                                    </code>
                                  </div>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    className="h-8 shrink-0 px-2 text-[10px]"
                                    onClick={() => copyPlaceholder(field.path, field.label)}
                                    title="Копировать для вставки в Word"
                                  >
                                    {copiedPath === field.path ? (
                                      <Check className="h-3 w-3 text-emerald-600" />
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
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </>
        ) : (
        <>
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="text-xs font-semibold text-slate-800">
              Предложения бота ({filteredSuggestions.length})
            </p>
            <p className="text-[10px] text-slate-500">
              Отметьте строки и исправьте текст, если бот ошибся
            </p>
          </div>

          {scan.isFetching && !suggestions.length ? (
            <p className="p-4 text-center text-xs text-slate-500">Читаем документ…</p>
          ) : filteredSuggestions.length === 0 ? (
            <p className="p-4 text-center text-xs text-slate-500">
              Нажмите «Сканировать» после загрузки договора с примерами данных
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredSuggestions.map((item) => (
                <li key={item.path} className="space-y-2 px-3 py-3">
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={Boolean(selected[item.path])}
                      disabled={item.status === 'already'}
                      onChange={(e) =>
                        setSelected((prev) => ({ ...prev, [item.path]: e.target.checked }))
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-medium text-slate-900">{item.label}</p>
                        <span className={cn('rounded px-1.5 py-0.5 text-[9px] font-medium', statusClass(item.status))}>
                          {statusLabel(item.status)}
                        </span>
                      </div>
                      <code className="mt-1 block break-all rounded bg-yellow-50 px-1 py-0.5 font-mono text-[10px] text-yellow-800">
                        {formatPlaceholder(item.path, 'docx', item.label, ruKeys)}
                      </code>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-7 shrink-0 px-2 text-[10px]"
                      onClick={() => copyPlaceholder(item.path, item.label)}
                      title="Скопировать и вставить в Word вручную"
                    >
                      {copiedPath === item.path ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </Button>
                  </div>

                  {item.status === 'missing_text' && (
                    <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[10px] text-amber-900">
                      Бот не нашёл этот текст — скопируйте плейсхолдер и вставьте в Word слева вручную.
                    </p>
                  )}

                  <label className="block text-[10px] font-medium text-slate-600">
                    Заменить в Word:
                    <Input
                      value={findEdits[item.path] ?? ''}
                      onChange={(e) =>
                        setFindEdits((prev) => ({ ...prev, [item.path]: e.target.value }))
                      }
                      className="mt-1 h-8 text-xs"
                      placeholder="Точный текст из документа"
                    />
                  </label>

                  {item.context ? (
                    <p className="rounded-md bg-slate-50 px-2 py-1.5 text-[10px] leading-relaxed">
                      {renderContext(item.context)}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="text-xs font-semibold text-slate-800">
              Не хватает в документе ({filteredMissing.length})
            </p>
            <p className="text-[10px] text-slate-500">
              Вставьте прочерк в Word или укажите текст для замены
            </p>
          </div>

          {filteredMissing.length === 0 ? (
            <p className="p-4 text-center text-xs text-emerald-700">Все обязательные поля на месте</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredMissing.map((field) => (
                <li key={field.path} className="space-y-2 px-3 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-900">{field.label}</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-7 px-2 text-[10px]"
                      onClick={() => copyPlaceholder(field.path, field.label)}
                    >
                      {copiedPath === field.path ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </Button>
                  </div>
                  <code className="block break-all rounded bg-yellow-50 px-1 py-0.5 font-mono text-[10px] text-yellow-800">
                    {field.placeholder}
                  </code>
                  <div className="flex gap-1.5">
                    <Input
                      value={manualFind[field.path] ?? ''}
                      onChange={(e) =>
                        setManualFind((prev) => ({ ...prev, [field.path]: e.target.value }))
                      }
                      placeholder="Текст из Word для замены"
                      className="h-8 flex-1 text-xs"
                    />
                    <Button
                      type="button"
                      variant="primary"
                      className="h-8 shrink-0 px-2 text-[10px]"
                      loading={applyReplacements.isPending}
                      disabled={!(manualFind[field.path] || '').trim()}
                      onClick={() => applyManual(field.path)}
                    >
                      <Wand2 className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 shrink-0 px-2 text-[10px]"
                      loading={applyBlanks.isPending}
                      onClick={() => applyBlanks.mutate([field.path])}
                      title="Вставить в прочерк"
                    >
                      <Sparkles className="h-3 w-3" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        </>
        )}
      </div>

      {panelMode === 'bot' && (
      <div className="shrink-0 space-y-2 border-t border-slate-100 pt-2">
        {applyReplacements.isError && (
          <p className="text-[11px] text-red-600">
            {applyReplacements.error instanceof Error
              ? applyReplacements.error.message
              : 'Ошибка применения'}
          </p>
        )}
        <Button
          type="button"
          variant="primary"
          className="h-9 w-full text-xs"
          disabled={!canEdit || selectedCount === 0}
          loading={applyReplacements.isPending}
          onClick={applySelected}
        >
          <CheckCircle2 className="h-4 w-4" />
          Применить выбранное ({selectedCount})
        </Button>
        <p className="text-center text-[10px] text-slate-500">
          Ошибся бот? Переключитесь на «Вручную в Word» и вставьте плейсхолдеры сами
        </p>
      </div>
      )}
    </div>
  )
}
