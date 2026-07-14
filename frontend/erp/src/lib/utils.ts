import { clsx, type ClassValue } from 'clsx'

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs)
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  try {
    return new Date(value).toLocaleString()
  } catch {
    return value
  }
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null) return '—'
  return value.toLocaleString()
}

export function statusColor(status: string): string {
  const map: Record<string, string> = {
    approved: 'bg-emerald-100 text-emerald-800',
    needs_review: 'bg-amber-100 text-amber-800',
    rejected: 'bg-red-100 text-red-800',
    processing: 'bg-blue-100 text-blue-800',
    uploaded: 'bg-slate-100 text-slate-700',
    failed: 'bg-red-100 text-red-800',
    active: 'bg-emerald-100 text-emerald-800',
    draft: 'bg-slate-100 text-slate-700',
    loaded: 'bg-emerald-100 text-emerald-800',
  }
  return map[status] ?? 'bg-slate-100 text-slate-700'
}


const STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  active: 'Активный',
  needs_review: 'На проверке',
  pending_approval: 'На согласовании',
  processing: 'Обработка',
  uploaded: 'Загружен',
  approved: 'Утверждён',
  loaded: 'Загружен в систему',
  rejected: 'Отклонён',
}

export function statusLabel(status: string | null | undefined): string {
  if (!status) return '—'
  return STATUS_LABELS[status] ?? status.replace(/_/g, ' ')
}
