import { Button } from '@/components/ui/Button'
import { AlertCircle } from 'lucide-react'

interface WordFieldsSyncBannerProps {
  visible: boolean
  onApply: () => void
  applying?: boolean
}

/** Shown when field values changed but Word was manually edited — user must apply fields. */
export function WordFieldsSyncBanner({ visible, onApply, applying = false }: WordFieldsSyncBannerProps) {
  if (!visible) return null

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">Поля изменились. Применить к тексту Word?</span>
      <Button size="sm" variant="outline" onClick={onApply} loading={applying}>
        Применить поля
      </Button>
    </div>
  )
}
