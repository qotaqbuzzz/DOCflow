import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { buildDocumentUrl } from '@/hooks/useDocumentNavigation'
import { api } from '@/lib/api'
import { useTenant } from '@/context/TenantContext'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import type { Contract } from '@/lib/types'
import { ExternalLink, FileText, Search, X } from 'lucide-react'

export interface ParentContractSelection {
  contractId: string
  contractNumber: string
  documentId?: string
}

interface ContractComboboxProps {
  contractId: string
  contractNumber: string
  documentId?: string
  onChange: (next: ParentContractSelection) => void
  readOnly?: boolean
  placeholder?: string
  excludeContractId?: string
  excludeDocumentId?: string
}

function formatContractLabel(c: Contract): string {
  const parts = [c.contract_number || 'Без номера']
  const party = c.buyer || c.seller
  if (party) parts.push(party)
  if (c.contract_date) parts.push(c.contract_date)
  return parts.join(' · ')
}

function ParentContractReadOnly({
  contractId,
  contractNumber,
  documentId,
}: {
  contractId: string
  contractNumber: string
  documentId?: string
}) {
  const resolved = useQuery({
    queryKey: ['contract-document', contractId],
    queryFn: () => api.getContract(contractId),
    enabled: !!contractId && !documentId,
    staleTime: 60_000,
  })

  const docId = documentId || resolved.data?.document_id
  const label = contractNumber || resolved.data?.contract_number || contractId

  if (!contractId && !contractNumber) {
    return <span className="text-slate-400">—</span>
  }

  if (docId) {
    return (
      <Link
        to={buildDocumentUrl(docId)}
        className="inline-flex w-full items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-100 hover:text-blue-900"
      >
        <ExternalLink className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
      </Link>
    )
  }

  return (
    <Link
      to={`/contracts/${contractId}`}
      className="inline-flex w-full items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 hover:bg-slate-100"
    >
      <ExternalLink className="h-4 w-4 shrink-0" />
      <span className="min-w-0 truncate">{label}</span>
    </Link>
  )
}

export function ContractCombobox({
  contractId,
  contractNumber,
  documentId,
  onChange,
  readOnly = false,
  placeholder = 'Поиск по номеру договора…',
  excludeContractId,
  excludeDocumentId,
}: ContractComboboxProps) {
  const { tenantId } = useTenant()
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [highlight, setHighlight] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])

  const suggestions = useQuery({
    queryKey: ['contract-suggest', tenantId, debouncedQuery],
    queryFn: () =>
      api.getContracts({
        tenant_id: tenantId ?? undefined,
        search: debouncedQuery || undefined,
        limit: 15,
        offset: 0,
      }),
    enabled: !!tenantId && open && !readOnly,
    staleTime: 30_000,
  })

  const options = (suggestions.data?.items ?? []).filter((c) => {
    if (excludeContractId && c.id === excludeContractId) return false
    if (excludeDocumentId && c.document_id === excludeDocumentId) return false
    return true
  })

  useEffect(() => {
    setHighlight(0)
  }, [debouncedQuery, options.length])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  useEffect(() => {
    if (open) {
      setQuery('')
      setDebouncedQuery('')
      requestAnimationFrame(() => searchRef.current?.focus())
    }
  }, [open])

  const pick = (c: Contract) => {
    const resolvedDocumentId =
      c.document_id && c.document_id !== excludeDocumentId ? c.document_id : undefined
    onChange({
      contractId: c.id,
      contractNumber: c.contract_number ?? '',
      documentId: resolvedDocumentId,
    })
    setOpen(false)
  }

  const clear = () => {
    onChange({ contractId: '', contractNumber: '', documentId: '' })
    setOpen(false)
  }

  if (readOnly) {
    return (
      <ParentContractReadOnly
        contractId={contractId}
        contractNumber={contractNumber}
        documentId={documentId}
      />
    )
  }

  const hasSelection = Boolean(contractId)

  return (
    <div ref={rootRef} className="relative w-full">
      {hasSelection ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">Основной договор</p>
            <p className="truncate text-sm font-medium text-slate-900">{contractNumber || contractId}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
            Изменить
          </Button>
          <button
            type="button"
            aria-label="Очистить выбор"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
            onClick={clear}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="h-auto w-full justify-start gap-2 px-3 py-2.5 text-left"
          onClick={() => setOpen(true)}
          disabled={!tenantId}
        >
          <FileText className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="text-sm font-medium text-slate-800">Выбрать основной договор</span>
        </Button>
      )}

      {!tenantId && !hasSelection && (
        <p className="mt-1 text-xs text-slate-500">Выберите организацию в шапке</p>
      )}

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchRef}
                id={listId}
                type="text"
                role="combobox"
                aria-expanded={open}
                aria-controls={`${listId}-listbox`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setHighlight((h) => Math.min(h + 1, Math.max(0, options.length - 1)))
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setHighlight((h) => Math.max(h - 1, 0))
                  }
                  if (e.key === 'Enter' && options[highlight]) {
                    e.preventDefault()
                    pick(options[highlight])
                  }
                  if (e.key === 'Escape') setOpen(false)
                }}
                placeholder={placeholder}
                className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>
          <ul id={`${listId}-listbox`} role="listbox" className="max-h-56 overflow-auto py-1">
            {!tenantId && (
              <li className="px-3 py-2 text-xs text-slate-500">Выберите организацию в шапке</li>
            )}
            {tenantId && suggestions.isLoading && (
              <li className="px-3 py-2 text-xs text-slate-500">Поиск…</li>
            )}
            {tenantId && !suggestions.isLoading && options.length === 0 && (
              <li className="px-3 py-2 text-xs text-slate-500">Договоры не найдены</li>
            )}
            {options.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === highlight}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm',
                    i === highlight ? 'bg-blue-50 text-blue-900' : 'text-slate-800 hover:bg-slate-50',
                  )}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => pick(c)}
                >
                  <span className="min-w-0 truncate">{formatContractLabel(c)}</span>
                  {c.status && <span className="shrink-0 text-[10px] uppercase text-slate-400">{c.status}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!hasSelection && (
        <p className="mt-1 text-xs text-amber-700">Обязательно для доп. соглашений и приложений</p>
      )}
    </div>
  )
}
