import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { enrichCounterpartyFromDb } from '@/lib/counterpartyProfile'
import { useTenant } from '@/context/TenantContext'
import { CreateCounterpartyForm } from '@/components/counterparties/CreateCounterpartyForm'
import { SlideOver } from '@/components/ui/SlideOver'
import { cn } from '@/lib/utils'
import type { Counterparty } from '@/lib/types'
import { Plus, Search } from 'lucide-react'

const default_input = 'h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20'
const underline_input = 'h-8 w-full border-0 border-b border-slate-300 bg-transparent pl-7 pr-8 text-sm text-slate-900 shadow-none placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-0'

interface CounterpartyComboboxProps {
  value: string
  onChange: (value: string) => void
  onSelectCounterparty?: (counterparty: Counterparty) => void
  readOnly?: boolean
  placeholder?: string
  inputClassName?: string
  variant?: 'default' | 'underline'
}

export function CounterpartyCombobox({
  value,
  onChange,
  onSelectCounterparty,
  readOnly = false,
  placeholder = 'Начните вводить название или БИН…',
  inputClassName,
  variant = 'default',
}: CounterpartyComboboxProps) {
  const { tenantId } = useTenant()
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [query, setQuery] = useState(value)
  const [debouncedQuery, setDebouncedQuery] = useState(value)
  const [highlight, setHighlight] = useState(0)

  useEffect(() => {
    setQuery(value)
  }, [value])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])

  const suggestions = useQuery({
    queryKey: ['counterparty-suggest', tenantId, debouncedQuery],
    queryFn: () =>
      api.getCounterparties({
        tenant_id: tenantId ?? undefined,
        search: debouncedQuery || undefined,
        limit: 12,
        offset: 0,
      }),
    enabled: !!tenantId && open && !readOnly,
    staleTime: 30_000,
  })

  const options = suggestions.data?.items ?? []
  const showCreateRow = !suggestions.isLoading
  const listCount = options.length + (showCreateRow ? 1 : 0)

  useEffect(() => {
    setHighlight(0)
  }, [debouncedQuery, options.length])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  const pick = async (cp: Counterparty) => {
    const enriched = await enrichCounterpartyFromDb(cp, api.getCounterparty)
    if (onSelectCounterparty) {
      onSelectCounterparty(enriched)
    } else {
      onChange(enriched.legal_name)
    }
    setQuery(enriched.legal_name)
    setOpen(false)
  }

  const openCreate = () => {
    setOpen(false)
    setCreateOpen(true)
  }

  const handleCreated = (_id: string, _legalName: string, counterparty?: Counterparty) => {
    setCreateOpen(false)
    if (counterparty) {
      pick(counterparty)
    }
  }

  if (readOnly) {
    return (
      <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
        {value || <span className="text-slate-400">—</span>}
      </div>
    )
  }

  if (!tenantId) {
    return (
      <input
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          onChange(e.target.value)
        }}
        placeholder="Выберите tenant для подсказок"
        className={cn(variant === "underline" ? underline_input : default_input, inputClassName)}
      />
    )
  }

  return (
    <>
      <div ref={rootRef} className="relative">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            value={query}
            placeholder={placeholder}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value)
              onChange(e.target.value)
              setOpen(true)
            }}
            onKeyDown={(e) => {
              if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
                setOpen(true)
                return
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setHighlight((h) => Math.min(h + 1, Math.max(listCount - 1, 0)))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setHighlight((h) => Math.max(h - 1, 0))
              } else if (e.key === 'Enter' && open) {
                e.preventDefault()
                if (highlight < options.length && options[highlight]) {
                  pick(options[highlight])
                } else if (showCreateRow) {
                  openCreate()
                }
              } else if (e.key === 'Escape') {
                setOpen(false)
              }
            }}
            className={cn(variant === "underline" ? underline_input : "h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-10 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 transition-colors duration-200 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20", inputClassName)}
          />
          <button
            type="button"
            onClick={openCreate}
            title="Создать контрагента"
            className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {open && (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg"
          >
            {suggestions.isLoading && (
              <li className="px-3 py-2 text-sm text-slate-500">Поиск…</li>
            )}
            {!suggestions.isLoading && options.length === 0 && (
              <li className="px-3 py-2 text-sm text-slate-500">
                {debouncedQuery ? 'Ничего не найдено' : 'Начните вводить или создайте нового'}
              </li>
            )}
            {options.map((cp, index) => (
              <li key={cp.id} role="option" aria-selected={index === highlight}>
                <button
                  type="button"
                  className={cn(
                    'flex w-full flex-col px-3 py-2 text-left text-sm transition-colors',
                    index === highlight ? 'bg-blue-50 text-blue-900' : 'text-slate-800 hover:bg-slate-50',
                  )}
                  onMouseEnter={() => setHighlight(index)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(cp)}
                >
                  <span className="font-medium">{cp.legal_name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    {[cp.bin, cp.country].filter(Boolean).join(' · ')}
                    {(() => {
                      const rel = (cp as Counterparty & { fields_json?: Record<string, unknown> }).fields_json?.reliability_status
                      if (!rel) return null
                      const label = String(rel)
                      const cls = label === 'trusted' ? 'bg-emerald-100 text-emerald-800' : label === 'risk' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                      return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${cls}`}>{label}</span>
                    })()}
                  </span>
                </button>
              </li>
            ))}
            {showCreateRow && (
              <li
                role="option"
                aria-selected={highlight === options.length}
                className="border-t border-slate-100"
              >
                <button
                  type="button"
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium transition-colors',
                    highlight === options.length
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-blue-600 hover:bg-blue-50',
                  )}
                  onMouseEnter={() => setHighlight(options.length)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={openCreate}
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>
                    Создать контрагента
                    {debouncedQuery ? ` «${debouncedQuery}»` : ''}
                  </span>
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      <SlideOver
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Новый контрагент"
        description="Добавьте контрагента в реестр и сразу подставьте в договор"
        width="md"
      >
        <CreateCounterpartyForm
          embedded
          defaultLegalName={query.trim() || debouncedQuery}
          onClose={() => setCreateOpen(false)}
          onSuccess={handleCreated}
        />
      </SlideOver>
    </>
  )
}
