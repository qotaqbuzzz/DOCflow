import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { cn } from '@/lib/utils'
import type { Tenant } from '@/lib/types'
import { Building2, ChevronDown, Search } from 'lucide-react'

interface TenantPickerProps {
  tenants: Tenant[]
  value: string
  onChange: (tenantId: string) => void
  disabled?: boolean
  loading?: boolean
  className?: string
}

export function TenantPicker({
  tenants,
  value,
  onChange,
  disabled,
  loading,
  className,
}: TenantPickerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const searchable = tenants.length > 5

  const selected = tenants.find((t) => t.id === value)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return tenants
    return tenants.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.bin.includes(q) ||
        (t.industry?.toLowerCase().includes(q) ?? false),
    )
  }, [tenants, search])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
        setSearch('')
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  if (!searchable) {
    return (
      <Select
        aria-label="Организация"
        compact
        className={cn('h-7 max-w-[11rem] px-2 text-[11px]', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || loading}
        placeholder={loading ? '…' : 'Организация'}
        options={tenants.map((t) => ({ value: t.id, label: t.name }))}
      />
    )
  }

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        aria-label="Организация"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled || loading}
        className="flex h-7 max-w-[11rem] cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] text-slate-900 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        onClick={() => setOpen((v) => !v)}
      >
        <Building2 className="h-3 w-3 shrink-0 text-slate-400" />
        <span className="truncate">{loading ? '…' : selected?.name ?? 'Организация'}</span>
        <ChevronDown className={cn('ml-auto h-3 w-3 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          id={listId}
          className="absolute right-0 z-50 mt-1 w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-slate-200 bg-white shadow-xl"
        >
          <div className="border-b border-slate-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                className="h-7 pl-7 text-[11px]"
                placeholder="Поиск ТОО…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoFocus
              />
            </div>
          </div>
          <ul className="max-h-52 overflow-y-auto py-1">
            {filtered.length === 0 && (
              <li className="px-3 py-2 text-[11px] text-slate-500">Не найдено</li>
            )}
            {filtered.map((tenant) => (
              <li key={tenant.id}>
                <button
                  type="button"
                  className={cn(
                    'flex w-full flex-col px-3 py-1.5 text-left text-[11px] hover:bg-slate-50',
                    tenant.id === value && 'bg-blue-50',
                  )}
                  onClick={() => {
                    onChange(tenant.id)
                    setOpen(false)
                    setSearch('')
                  }}
                >
                  <span className="font-medium text-slate-900">{tenant.name}</span>
                  <span className="text-[10px] text-slate-500">БИН {tenant.bin}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
