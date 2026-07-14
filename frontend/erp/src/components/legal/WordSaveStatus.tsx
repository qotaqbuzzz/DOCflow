interface WordSaveStatusProps {
  modified: boolean
  className?: string
}

/** OnlyOffice autosave indicator: modified=true while there are unsaved edits. */
export function WordSaveStatus({ modified, className }: WordSaveStatusProps) {
  if (modified) {
    return (
      <span className={className ?? 'text-xs text-amber-600'}>
        Word: сохранение…
      </span>
    )
  }
  return (
    <span className={className ?? 'text-xs text-emerald-600'}>
      Word сохранён
    </span>
  )
}
