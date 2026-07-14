import { cn } from '@/lib/utils'
import { EntityRowActions, type EntityActionItem } from '@/components/ui/EntityRowActions'
import type { DocumentCardLayout } from '@/lib/documentCardLayouts'
import type { ReactNode } from 'react'
import {
  Copy,
  FileOutput,
  FileUp,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Save,
  ScanLine,
} from 'lucide-react'

const CARD_TABS = [
  { id: 'properties', label: 'Свойства' },
  { id: 'tasks', label: 'Задачи' },
  { id: 'issuance', label: 'Выдача' },
  { id: 'execution', label: 'Исполнение' },
  { id: 'links', label: 'Связи' },
]

interface DocumentCardShellProps {
  layout: DocumentCardLayout
  title?: string
  subtitle?: string
  documentId?: string | null
  mode?: 'create' | 'view'
  children: ReactNode
  className?: string
  overflowItems?: EntityActionItem[]
  onVersionsClick?: () => void
  versionsDisabled?: boolean
}

function ToolbarButton({
  children,
  disabled,
}: {
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors',
        disabled ? 'cursor-not-allowed opacity-50' : 'hover:bg-slate-50',
      )}
    >
      {children}
    </button>
  )
}

export function DocumentCardShell({
  layout,
  title,
  subtitle,
  documentId,
  mode = 'view',
  children,
  className,
  overflowItems,
  onVersionsClick,
  versionsDisabled,
}: DocumentCardShellProps) {
  const cardTitle = title ?? layout.title ?? 'Документ'
  const heading = mode === 'create' ? `${cardTitle} (новая запись)` : cardTitle

  return (
    <div className={cn('overflow-hidden rounded-lg border border-slate-200 bg-[#eef2f7] shadow-sm', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-slate-900">{heading}</h3>
          {subtitle && <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {documentId && <span className="rounded border border-slate-200 px-2 py-1">ИД: {documentId.slice(0, 8)}</span>}
          <button type="button" disabled={versionsDisabled} onClick={onVersionsClick} className={cn("rounded border border-slate-200 px-2 py-1", versionsDisabled ? "cursor-not-allowed opacity-50" : "hover:bg-slate-50")}>Версии</button>
          <button type="button" className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50">Доступ</button>
        </div>
      </div>

      <div className="border-b border-slate-200 bg-white px-2">
        <div className="flex gap-0 overflow-x-auto">
          {CARD_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              disabled={tab.id !== 'properties'}
              className={cn(
                'shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                tab.id === 'properties'
                  ? 'border-blue-600 text-blue-700'
                  : 'cursor-not-allowed border-transparent text-slate-400',
              )}
              title={tab.id !== 'properties' ? 'Скоро' : undefined}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-[#f8fafc] px-3 py-2">
        <div className="flex items-center gap-1">
          <button type="button" disabled className="rounded p-1.5 text-slate-400" title="Сохранить"><Save className="h-4 w-4" /></button>
          <button type="button" disabled className="rounded p-1.5 text-slate-400" title="Отменить"><RotateCcw className="h-4 w-4" /></button>
          <button type="button" disabled className="rounded p-1.5 text-slate-400" title="Обновить"><RefreshCw className="h-4 w-4" /></button>
          <button type="button" disabled className="rounded p-1.5 text-slate-400" title="Копировать"><Copy className="h-4 w-4" /></button>
        </div>
        <div className="hidden h-5 w-px bg-slate-200 sm:block" />
        <ToolbarButton disabled={mode !== 'create'}><FileUp className="h-3.5 w-3.5" /> Создать из файла</ToolbarButton>
        <ToolbarButton disabled={mode !== 'create'}><FileOutput className="h-3.5 w-3.5" /> Создать из шаблона</ToolbarButton>
        <ToolbarButton disabled><ScanLine className="h-3.5 w-3.5" /> Создать со сканера</ToolbarButton>
        <ToolbarButton disabled>Регистрация ▾</ToolbarButton>
        <ToolbarButton disabled>Отправка ▾</ToolbarButton>
        <ToolbarButton disabled>Отчёты ▾</ToolbarButton>
        {overflowItems && overflowItems.length > 0 ? <EntityRowActions items={overflowItems} /> : <button type="button" disabled className="rounded p-1.5 text-slate-400"><MoreHorizontal className="h-4 w-4" /></button>}
      </div>

      <div className="p-3">{children}</div>
    </div>
  )
}
