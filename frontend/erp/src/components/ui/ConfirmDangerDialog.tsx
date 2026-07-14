import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

interface ConfirmDangerDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  confirmPhrase?: string
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDangerDialog({
  open,
  title,
  description,
  confirmLabel = 'Удалить',
  confirmPhrase,
  loading,
  onConfirm,
  onCancel,
}: ConfirmDangerDialogProps) {
  const [phrase, setPhrase] = useState('')

  useEffect(() => {
    if (!open) setPhrase('')
  }, [open])

  if (!open) return null

  const phraseOk = !confirmPhrase || phrase.trim().toUpperCase() === confirmPhrase.toUpperCase()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
        <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
        <p className="mt-2 text-sm text-slate-600">{description}</p>
        {confirmPhrase && (
          <div className="mt-4">
            <Input
              label={`Введите «${confirmPhrase}» для подтверждения`}
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
            />
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel} disabled={loading}>
            Отмена
          </Button>
          <Button variant="primary" className="bg-red-600 hover:bg-red-700" disabled={!phraseOk || loading} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
